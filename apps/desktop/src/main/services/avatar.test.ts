import { ApiError, AVATAR_FACES, DEFAULT_AVATAR_FACE, type OnboardingInput } from '@allemni/contract'
import { openDb } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createSecretStore, type SafeStorageLike } from '../ai/secrets'
import type { Simli, SimliError } from '../audio/simli'
import { createContext } from './context'
import { createApi } from './index'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const GOOD = 'simli_good_0123456789'
const ICE = [{ urls: 'stun:stun.example:3478' }]

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'en',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: null,
  minutesPerDay: 20,
}

const safeStorage: SafeStorageLike = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(`enc:${Buffer.from(s).toString('base64')}`),
  decryptString: (b) => Buffer.from(b.toString().replace(/^enc:/, ''), 'base64').toString(),
}

/** Only GOOD is a real key; `tokenError` makes every token request fail that way. */
function fakeSimli(secrets: { read(name: 'simli'): string | null }, tokenError?: SimliError['error']) {
  const faces: string[] = []
  const simli: Simli = {
    async token(faceId) {
      faces.push(faceId)
      if (secrets.read('simli') === null) return { error: 'no_key' }
      return tokenError ? { error: tokenError } : { token: `tok-${faceId}` }
    },
    async iceServers(key) {
      const used = key ?? secrets.read('simli')
      if (used === null) return { error: 'no_key' }
      return used === GOOD ? ICE : { error: 'bad_key' }
    },
  }
  return { simli, faces }
}

async function setup(tokenError?: SimliError['error']) {
  const secrets = createSecretStore({ safeStorage, userDataDir: await mkdtemp(join(tmpdir(), 'allemni-avatar-')) })
  const fake = fakeSimli(secrets, tokenError)
  const ctx = await createContext({ db: await openDb({}), secrets, simli: fake.simli })
  const api = createApi(ctx)
  await api.completeOnboarding(onboarding)
  return { api, secrets, faces: fake.faces }
}

const code = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof ApiError ? [e.code, e.message] : e),
  )

describe('avatar settings', () => {
  it('starts off, with no key and the default face', async () => {
    const { api } = await setup()
    expect(await api.getAvatarSettings()).toEqual({ keySaved: false, enabled: false, faceId: DEFAULT_AVATAR_FACE })
  })

  it('refuses a key Simli does not accept and stores nothing', async () => {
    const { api, secrets } = await setup()
    expect(await code(api.saveSimliKey({ key: 'simli_bad_000000' }))).toEqual(['invalid_input', 'bad_key'])
    expect(secrets.read('simli')).toBeNull()
  })

  it('saves a good key, turns the tutor on, and turns it off with the key removed', async () => {
    const { api, secrets } = await setup()
    expect(await api.saveSimliKey({ key: GOOD })).toEqual({ keySaved: true, enabled: true, faceId: DEFAULT_AVATAR_FACE })
    expect(secrets.read('simli')).toBe(GOOD)
    expect(await api.clearSimliKey()).toEqual({ keySaved: false, enabled: false, faceId: DEFAULT_AVATAR_FACE })
    expect(secrets.read('simli')).toBeNull()
  })

  it('needs a key to turn on, and keeps the chosen face', async () => {
    const { api } = await setup()
    expect(await code(api.setAvatarSettings({ enabled: true }))).toEqual(['invalid_input', 'Save a Simli key first'])
    await api.saveSimliKey({ key: GOOD })
    const face = AVATAR_FACES[2].id
    expect(await api.setAvatarSettings({ faceId: face, enabled: false })).toEqual({ keySaved: true, enabled: false, faceId: face })
  })
})

describe('startAvatarSession', () => {
  it('is not ready while the tutor is off', async () => {
    const { api, faces } = await setup()
    expect(await code(api.startAvatarSession())).toEqual(['not_ready', 'disabled'])
    expect(faces).toEqual([])
  })

  it('mints a token for the chosen face, with the ICE servers', async () => {
    const { api, faces } = await setup()
    await api.saveSimliKey({ key: GOOD })
    await api.setAvatarSettings({ faceId: AVATAR_FACES[1].id })
    expect(await api.startAvatarSession()).toEqual({ token: `tok-${AVATAR_FACES[1].id}`, iceServers: ICE })
    expect(faces).toEqual([AVATAR_FACES[1].id])
  })

  it.each([
    ['quota', ['invalid_input', 'quota']],
    ['face', ['invalid_input', 'face']],
    ['offline', ['not_ready', 'offline']],
  ] as const)('passes on Simli’s %s refusal without its text', async (error, expected) => {
    const { api } = await setup(error)
    await api.saveSimliKey({ key: GOOD })
    expect(await code(api.startAvatarSession())).toEqual(expected)
  })
})
