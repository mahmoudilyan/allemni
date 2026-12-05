import { createHash, randomBytes, randomInt } from 'node:crypto'
import { createDevice, findActiveDeviceByHash, getFirstUser, revokeDevice, touchDevice, type Db, type Device } from '@allemni/db'

const CODE_TTL_MS = 5 * 60_000
const MAX_FAILURES = 5
const TOUCH_EVERY_MS = 60_000
const TOKEN = /^[A-Za-z0-9_-]{43}$/

export type RedeemResult = { token: string } | { error: 'invalid' | 'expired' | 'locked' }

export interface Pairing {
  /** Replaces any live code, and clears a lock. */
  newCode(): { code: string; expiresAt: string }
  redeem(code: string, deviceName: string): Promise<RedeemResult>
  authenticate(token: string | undefined): Promise<Device | null>
  revoke(deviceId: string): Promise<void>
}

/** At most one code exists. Using it, letting it expire or locking it ends it. */
type CodeState =
  | { kind: 'none' }
  | { kind: 'live'; code: string; expiresAt: number; failures: number }
  | { kind: 'locked' }

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

export function createPairing({
  db,
  clock,
  random = (max) => randomInt(0, max),
}: {
  db: Db
  clock: () => Date
  /** Uniform integer in [0, max); crypto.randomInt unless a test injects one. */
  random?: (max: number) => number
}): Pairing {
  let state: CodeState = { kind: 'none' }

  return {
    newCode() {
      const code = String(random(1_000_000)).padStart(6, '0')
      const expiresAt = clock().getTime() + CODE_TTL_MS
      state = { kind: 'live', code, expiresAt, failures: 0 }
      return { code, expiresAt: new Date(expiresAt).toISOString() }
    },

    async redeem(code, deviceName) {
      if (state.kind === 'locked') return { error: 'locked' }
      if (state.kind === 'none') return { error: 'invalid' }
      const now = clock()
      if (now.getTime() > state.expiresAt) {
        state = { kind: 'none' }
        return { error: 'expired' }
      }
      if (code !== state.code) {
        state.failures += 1
        if (state.failures < MAX_FAILURES) return { error: 'invalid' }
        state = { kind: 'locked' }
        return { error: 'locked' }
      }
      // Spend the code before any await so two racing requests cannot both pair.
      state = { kind: 'none' }
      const user = await getFirstUser(db)
      if (!user) return { error: 'invalid' }
      const token = randomBytes(32).toString('base64url')
      const device = await createDevice(db, { userId: user.id, name: deviceName, tokenHash: sha256(token) })
      await touchDevice(db, device.id, now)
      return { token }
    },

    async authenticate(token) {
      if (token === undefined || !TOKEN.test(token)) return null
      const device = await findActiveDeviceByHash(db, sha256(token))
      if (!device) return null
      const now = clock()
      if (now.getTime() - device.lastSeenAt.getTime() >= TOUCH_EVERY_MS) await touchDevice(db, device.id, now)
      return device
    },

    revoke: (deviceId) => revokeDevice(db, deviceId, clock()),
  }
}
