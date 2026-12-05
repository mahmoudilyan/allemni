import { createHash } from 'node:crypto'
import { createUser, listDevices, openDb, type Db } from '@allemni/db'
import { beforeEach, describe, expect, it } from 'vitest'
import { createPairing, type Pairing } from './pairing'

const START = new Date('2026-11-12T09:00:00Z')
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

let db: Db
let userId: string
let now: Date
let pairing: Pairing

beforeEach(async () => {
  db = await openDb({})
  const user = await createUser(db, {
    displayName: 'Mahmoud',
    uiLocale: 'ar',
    explanationLocale: 'ar',
    timeZone: 'Europe/Istanbul',
  })
  userId = user.id
  now = START
  pairing = createPairing({ db, clock: () => now })
})

async function pair(): Promise<string> {
  const { code } = pairing.newCode()
  const result = await pairing.redeem(code, 'iPhone')
  if (!('token' in result)) throw new Error(`pairing failed: ${result.error}`)
  return result.token
}

describe('createPairing', () => {
  it('a code is 6 digits and lives 5 minutes', () => {
    const { code, expiresAt } = pairing.newCode()
    expect(code).toMatch(/^\d{6}$/)
    expect(expiresAt).toBe(new Date(START.getTime() + 5 * 60_000).toISOString())
  })

  it('stores only sha256(token), never the token', async () => {
    const token = await pair()
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const [device] = await listDevices(db, userId)
    expect(device?.tokenHash).toBe(sha256(token))
    expect(JSON.stringify(device)).not.toContain(token)
  })

  it('authenticate: paired token → device; unknown, missing or revoked → null', async () => {
    const token = await pair()
    const device = await pairing.authenticate(token)
    expect(device?.name).toBe('iPhone')
    expect(await pairing.authenticate('A'.repeat(43))).toBeNull()
    expect(await pairing.authenticate(undefined)).toBeNull()
    if (!device) return
    await pairing.revoke(device.id)
    expect(await pairing.authenticate(token)).toBeNull()
  })

  it('a new code replaces the live one', async () => {
    const first = pairing.newCode().code
    let second = pairing.newCode().code
    while (second === first) second = pairing.newCode().code
    expect(await pairing.redeem(first, 'iPhone')).toEqual({ error: 'invalid' })
    expect(await pairing.redeem(second, 'iPhone')).toHaveProperty('token')
  })

  it('a new code clears a lock', async () => {
    const { code } = pairing.newCode()
    for (let i = 0; i < 5; i++) await pairing.redeem(code === '000000' ? '111111' : '000000', 'x')
    expect(await pairing.redeem(code, 'iPhone')).toEqual({ error: 'locked' })
    expect(await pairing.redeem(pairing.newCode().code, 'iPhone')).toHaveProperty('token')
  })

  it('authenticate touches last_seen_at at most once per minute', async () => {
    const token = await pair()
    const lastSeen = async () => (await listDevices(db, userId))[0]?.lastSeenAt.getTime()
    const paired = await lastSeen()
    now = new Date(START.getTime() + 30_000)
    await pairing.authenticate(token)
    expect(await lastSeen()).toBe(paired)
    now = new Date(START.getTime() + 61_000)
    await pairing.authenticate(token)
    expect(await lastSeen()).toBe(now.getTime())
  })
})
