import { describe, expect, it } from 'vitest'
import { openDb } from '../client'
import { createUser, updateUser } from './users'
import { createDevice, findActiveDeviceByHash, listDevices, revokeDevice, touchDevice } from './devices'

const USER = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const HASH = 'a'.repeat(64)
const at = (minute: number) => new Date(Date.UTC(2026, 10, 12, 10, minute))

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('devices repo', { timeout: 30_000 }, () => {
  it('createDevice round-trips through findActiveDeviceByHash', async () => {
    const db = await openDb({})
    const device = await createDevice(db, { userId: USER, name: 'iPhone', tokenHash: HASH })

    expect(device).toMatchObject({ userId: USER, name: 'iPhone', tokenHash: HASH, revokedAt: null })
    expect(await findActiveDeviceByHash(db, HASH)).toEqual(device)
    expect(await findActiveDeviceByHash(db, 'b'.repeat(64))).toBeNull()
  })

  it('a revoked device is not found, and revoking again keeps the first time', async () => {
    const db = await openDb({})
    const device = await createDevice(db, { userId: USER, name: 'iPhone', tokenHash: HASH })

    await revokeDevice(db, device.id, at(0))
    await revokeDevice(db, device.id, at(5))

    expect(await findActiveDeviceByHash(db, HASH)).toBeNull()
    expect(await listDevices(db, USER)).toMatchObject([{ id: device.id, revokedAt: at(0) }])
  })

  it('touchDevice updates last_seen_at', async () => {
    const db = await openDb({})
    const device = await createDevice(db, { userId: USER, name: 'iPhone', tokenHash: HASH })

    await touchDevice(db, device.id, at(30))

    expect(await findActiveDeviceByHash(db, HASH)).toEqual({ ...device, lastSeenAt: at(30) })
  })

  it('rejects a duplicate token_hash', async () => {
    const db = await openDb({})
    await createDevice(db, { userId: USER, name: 'iPhone', tokenHash: HASH })

    await expect(createDevice(db, { userId: USER, name: 'Android', tokenHash: HASH })).rejects.toThrow()
  })

  it('listDevices is active first, newest first, and only for that user', async () => {
    const db = await openDb({})
    const old = await createDevice(db, { userId: USER, name: 'old', tokenHash: '1'.repeat(64) })
    const revoked = await createDevice(db, { userId: USER, name: 'revoked', tokenHash: '2'.repeat(64) })
    const newest = await createDevice(db, { userId: USER, name: 'newest', tokenHash: '3'.repeat(64) })
    await createDevice(db, { userId: OTHER, name: 'theirs', tokenHash: '4'.repeat(64) })
    await revokeDevice(db, revoked.id, at(0))

    expect((await listDevices(db, USER)).map((d) => d.id)).toEqual([newest.id, old.id, revoked.id])
  })
})

describe('users voice settings', { timeout: 30_000 }, () => {
  it('default to autoplay on at normal speed, and update', async () => {
    const db = await openDb({})
    const user = await createUser(db, { displayName: 'Mahmoud', uiLocale: 'ar', explanationLocale: 'ar', timeZone: 'Europe/Istanbul' })

    expect(user).toMatchObject({ voiceAutoplay: true, voiceRate: 1 })
    expect(await updateUser(db, user.id, { voiceAutoplay: false, voiceRate: 0.75 }))
      .toEqual({ ...user, voiceAutoplay: false, voiceRate: 0.75 })
  })
})
