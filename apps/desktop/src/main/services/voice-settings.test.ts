import { mkdtemp, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type { OnboardingInput } from '@allemni/contract'
import { openDb } from '@allemni/db'
import { describe, expect, it, vi } from 'vitest'
import { createSecretStore, type SafeStorageLike } from '../ai/secrets'
import { createElevenLabs } from '../audio/elevenlabs'
import { createGoogleTts } from '../audio/google'
import type { Stt } from '../audio/stt'
import { createTts } from '../audio/tts'
import type { Runner } from '../proc'
import { createContext } from './context'
import { createApi } from './index'

const NOW = new Date('2026-11-13T09:00:00Z')
const GOOD = 'sk_good_0123456789'
const MP3 = new Uint8Array([0xff, 0xfb, 0x90, 0x00])
const GOOGLE = 'AIza-good-0123456789'
const GOOGLE_DISABLED = 'AIza-disabled-0123456789'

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

/** say lists `voices` and writes whatever file it is asked for; `spoken` counts real say runs. */
function fakeRunner(voices: string) {
  const spoken: string[] = []
  const runner: Runner = async (cmd, args) => {
    if (basename(cmd) === 'say' && args[1] === '?') return { stdout: `${voices}\n`, stderr: '', code: 0 }
    if (basename(cmd) === 'say') spoken.push(args[1] ?? '')
    const out = basename(cmd) === 'say' ? args[args.indexOf('-o') + 1] : args.at(-1)
    if (out !== undefined) await writeFile(out, 'audio')
    return { stdout: '', stderr: '', code: 0 }
  }
  return { runner, spoken }
}

type Server = { tts: 'ok' | 'quota' | 'offline'; stt?: 'ok' | 'quota' | 'offline'; google?: 'ok' | 'quota' | 'billing' | 'offline' }

/** A fake api.elevenlabs.io: only GOOD is a real key. */
function fakeElevenLabs(server: Server) {
  const ttsCalls: string[] = []
  const sttCalls: Uint8Array[] = []
  const fetch = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const key = new Headers(init.headers).get('xi-api-key')
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
    if (key !== GOOD) return json({ detail: { status: 'invalid_api_key' } }, 401)
    if (url.pathname === '/v1/user/subscription') return json({ character_count: 12_400, character_limit: 30_000 })
    if (url.pathname === '/v1/shared-voices') return json({ voices: [{ voice_id: 'ayse', name: 'Ayşe', accent: 'istanbul' }] })
    if (url.pathname === '/v1/voices') return json({ voices: [{ voice_id: 'mine', name: 'My voice', labels: {} }] })
    if (url.pathname === '/v1/speech-to-text') {
      const file = (init.body as FormData).get('file') as Blob
      sttCalls.push(new Uint8Array(await file.arrayBuffer()))
      if (server.stt === 'offline') throw new TypeError('fetch failed')
      if (server.stt === 'quota') return json({ detail: { status: 'quota_exceeded' } }, 429)
      return json({ text: 'Bir çay lütfen' })
    }
    if (url.pathname.startsWith('/v1/text-to-speech/')) {
      ttsCalls.push(url.pathname.split('/').at(-1) ?? '')
      if (server.tts === 'offline') throw new TypeError('fetch failed')
      if (server.tts === 'quota') return json({ detail: { status: 'quota_exceeded' } }, 401)
      return new Response(MP3)
    }
    return json({}, 404)
  }) as unknown as typeof globalThis.fetch
  return { fetch, ttsCalls, sttCalls }
}

/** A fake texttospeech.googleapis.com: GOOGLE works, GOOGLE_DISABLED has the API off, any other key is invalid. */
function fakeGoogle(server: Server) {
  const ttsCalls: { name: string; speakingRate: number; text: string }[] = []
  const urls: string[] = []
  const fetch = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    urls.push(url.href)
    if (server.google === 'offline') throw new TypeError('fetch failed')
    const key = new Headers(init.headers).get('x-goog-api-key')
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
    const error = (code: number, status: string, reason: string) =>
      json({ error: { code, status, message: `API key ${key ?? ''} refused`, details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason }] } }, code)
    if (key === GOOGLE_DISABLED) return error(403, 'PERMISSION_DENIED', 'SERVICE_DISABLED')
    if (key !== GOOGLE) return error(400, 'INVALID_ARGUMENT', 'API_KEY_INVALID')
    // A project with billing off refuses every call, the voice list included.
    if (server.google === 'billing') return error(403, 'PERMISSION_DENIED', 'BILLING_DISABLED')
    if (url.pathname === '/v1/voices') {
      return json({
        voices: [
          { languageCodes: ['tr-TR'], name: 'tr-TR-Wavenet-A', ssmlGender: 'FEMALE', naturalSampleRateHertz: 24000 },
          { languageCodes: ['tr-TR'], name: 'tr-TR-Wavenet-B', ssmlGender: 'MALE', naturalSampleRateHertz: 24000 },
        ],
      })
    }
    if (url.pathname === '/v1/text:synthesize') {
      const body = JSON.parse(String(init.body)) as { input: { text: string }; voice: { name: string }; audioConfig: { speakingRate: number } }
      ttsCalls.push({ name: body.voice.name, speakingRate: body.audioConfig.speakingRate, text: body.input.text })
      if (server.google === 'quota') return error(429, 'RESOURCE_EXHAUSTED', 'RATE_LIMIT_EXCEEDED')
      return json({ audioContent: Buffer.from(MP3).toString('base64') })
    }
    return json({}, 404)
  }) as unknown as typeof globalThis.fetch
  return { fetch, ttsCalls, urls }
}

async function setup(a: { voices?: string; server?: Server; whisper?: Stt; storage?: SafeStorageLike } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'allemni-voice-settings-'))
  const secrets = createSecretStore({ safeStorage: a.storage ?? safeStorage, userDataDir: root })
  const server = a.server ?? { tts: 'ok' }
  const remote = fakeElevenLabs(server)
  const eleven = createElevenLabs({ key: () => secrets.read('elevenlabs'), fetch: remote.fetch })
  const googleServer = fakeGoogle(server)
  const google = createGoogleTts({ key: () => secrets.read('google'), fetch: googleServer.fetch })
  const say = fakeRunner(a.voices ?? 'Yelda               tr_TR    # Merhaba, benim adım Yelda.')
  const tts = createTts({ runner: say.runner, dir: join(root, 'audio'), tmpDir: join(root, 'tmp'), eleven, google })
  const ctx = await createContext({ db: await openDb({}), clock: () => NOW, tts, secrets, eleven, google, stt: a.whisper })
  const api = createApi(ctx)
  await api.completeOnboarding(onboarding)
  return { api, root, server, remote, googleServer, say, secrets }
}

describe('voice settings', () => {
  it('a new learner uses the Mac voice and whisper, with no key', async () => {
    const { api } = await setup()
    expect(await api.getVoiceSettings()).toEqual({
      tts: 'mac',
      ttsVoiceId: null,
      stt: 'whisper',
      keySaved: false,
      usage: null,
      keyRejected: false,
      googleKeySet: false,
      googleKeyRejected: false,
      googleVoice: null,
      macVoice: 'Yelda',
      macEnhanced: false,
      handsFree: true,
      speakReplies: true,
      endSilenceMs: 1000,
    })
  })

  it('hands-free settings save per learner, and getVoiceSettings (a phone method) reads them back', async () => {
    const { api } = await setup()
    const saved = await api.setVoiceSettings({ handsFree: false, speakReplies: false, endSilenceMs: 1500 })
    expect(saved).toMatchObject({ handsFree: false, speakReplies: false, endSilenceMs: 1500, tts: 'mac', stt: 'whisper' })
    expect(await api.getVoiceSettings()).toMatchObject({ handsFree: false, speakReplies: false, endSilenceMs: 1500 })
    expect(await api.setVoiceSettings({ handsFree: true })).toMatchObject({ handsFree: true, speakReplies: false, endSilenceMs: 1500 })
  })

  it('reports an installed enhanced Mac voice', async () => {
    const { api } = await setup({ voices: 'Yelda (Enhanced)    tr_TR    # Merhaba, benim adım Yelda.' })
    expect(await api.getVoiceSettings()).toMatchObject({ macVoice: 'Yelda (Enhanced)', macEnhanced: true })
  })

  it('saving a good key switches to ElevenLabs with the first Turkish voice and shows usage, never the key', async () => {
    const { api } = await setup()
    const saved = await api.saveElevenLabsKey({ key: GOOD })
    expect(saved).toMatchObject({ tts: 'elevenlabs', ttsVoiceId: 'ayse', keySaved: true, usage: { used: 12_400, limit: 30_000 } })
    expect(JSON.stringify(saved)).not.toContain(GOOD)
    expect(JSON.stringify(await api.getVoiceSettings())).not.toContain(GOOD)
    expect(JSON.stringify(await api.getVoiceStatus())).not.toContain(GOOD)
  })

  it('a key ElevenLabs does not accept is refused and leaves no file', async () => {
    const { api, root } = await setup()
    await expect(api.saveElevenLabsKey({ key: 'sk_wrong' })).rejects.toMatchObject({ code: 'invalid_input', message: 'bad_key' })
    expect(await readdir(join(root, 'secrets')).catch(() => [])).toEqual([])
    expect(await api.getVoiceSettings()).toMatchObject({ tts: 'mac', keySaved: false })
  })

  it('without OS encryption a good key is refused, stored nowhere, and never named in the error', async () => {
    const { api, root } = await setup({ storage: { ...safeStorage, isEncryptionAvailable: () => false } })
    const failure = await api.saveElevenLabsKey({ key: GOOD }).catch((error: unknown) => error)
    expect(failure).toMatchObject({ code: 'internal' })
    expect(JSON.stringify(failure)).not.toContain(GOOD)
    expect(String((failure as Error).message)).not.toContain(GOOD)
    expect(await readdir(join(root, 'secrets')).catch(() => [])).toEqual([])
    expect(await api.getVoiceSettings()).toMatchObject({ tts: 'mac', keySaved: false })
  })

  it('a saved key ElevenLabs stops accepting is reported as rejected', async () => {
    const { api, secrets } = await setup()
    await api.saveElevenLabsKey({ key: GOOD })
    secrets.save('elevenlabs', 'sk_revoked')
    const settings = await api.getVoiceSettings()
    expect(settings).toMatchObject({ keySaved: true, usage: null, keyRejected: true })
    expect(JSON.stringify(settings)).not.toContain('sk_revoked')
  })

  it('choosing ElevenLabs without a key is invalid', async () => {
    const { api } = await setup()
    await expect(api.setVoiceSettings({ tts: 'elevenlabs' })).rejects.toMatchObject({ code: 'invalid_input' })
  })

  it('a voice can be chosen and the provider switched back to the Mac', async () => {
    const { api } = await setup()
    await api.saveElevenLabsKey({ key: GOOD })
    expect(await api.setVoiceSettings({ ttsVoiceId: 'mine' })).toMatchObject({ tts: 'elevenlabs', ttsVoiceId: 'mine' })
    expect(await api.setVoiceSettings({ tts: 'mac' })).toMatchObject({ tts: 'mac', ttsVoiceId: 'mine', keySaved: true })
  })

  it('removing the key goes back to the Mac voice and deletes the file', async () => {
    const { api, root } = await setup()
    await api.saveElevenLabsKey({ key: GOOD })
    expect(await api.clearElevenLabsKey()).toMatchObject({ tts: 'mac', ttsVoiceId: null, keySaved: false, usage: null })
    expect(await readdir(join(root, 'secrets'))).toEqual([])
  })

  it('lists library voices first, then the learner’s own', async () => {
    const { api } = await setup()
    await api.saveElevenLabsKey({ key: GOOD })
    expect((await api.listElevenLabsVoices()).map((v) => v.id)).toEqual(['ayse', 'mine'])
  })

  it('previews a voice as a playable clip', async () => {
    const { api, remote } = await setup()
    await api.saveElevenLabsKey({ key: GOOD })
    expect(await api.previewVoice({ voiceId: 'mine' })).toEqual({ url: expect.stringMatching(/^allemni-audio:\/\/clip\/[0-9a-f]{64}\.m4a$/) })
    expect(remote.ttsCalls).toEqual(['mine'])
  })
})

describe('speaking with ElevenLabs', () => {
  it('the same text twice is one ElevenLabs call; another voice is a new one', async () => {
    const { api, remote, say } = await setup()
    await api.saveElevenLabsKey({ key: GOOD })
    const first = await api.speak({ text: 'Merhaba', lang: 'tr' })
    expect(await api.speak({ text: 'Merhaba', lang: 'tr' })).toEqual(first)
    expect(remote.ttsCalls).toEqual(['ayse'])

    await api.setVoiceSettings({ ttsVoiceId: 'mine' })
    expect(await api.speak({ text: 'Merhaba', lang: 'tr' })).not.toEqual(first)
    expect(remote.ttsCalls).toEqual(['ayse', 'mine'])
    expect(say.spoken).toEqual([])
  })

  it.each([
    ['quota', 'quota'],
    ['offline', 'offline'],
  ] as const)('%s: the clip still plays, from the Mac voice, and says why', async (tts, fellBack) => {
    const { api, server, say } = await setup()
    await api.saveElevenLabsKey({ key: GOOD })
    server.tts = tts
    expect(await api.speak({ text: 'Merhaba', lang: 'tr' })).toEqual({ url: expect.stringMatching(/^allemni-audio:/), fellBack, fellBackFrom: 'elevenlabs' })
    expect(say.spoken).toEqual(['Yelda'])
  })

  it('the Mac voice choice speaks with say only', async () => {
    const { api, remote } = await setup()
    await api.saveElevenLabsKey({ key: GOOD })
    await api.setVoiceSettings({ tts: 'mac' })
    expect(await api.speak({ text: 'Merhaba', lang: 'tr' })).toEqual({ url: expect.stringMatching(/^allemni-audio:/) })
    expect(remote.ttsCalls).toEqual([])
  })
})

/** Every thrown error and every settings answer, as text, so a test can check none names a key. */
const textOf = (value: unknown) => (value instanceof Error ? `${value.message} ${JSON.stringify(value)}` : JSON.stringify(value))

describe('Google voice settings', () => {
  it('saving a good key switches to Google with the first Turkish voice, and never shows the key', async () => {
    const { api, googleServer } = await setup()
    const saved = await api.saveGoogleKey({ key: GOOGLE })
    expect(saved).toMatchObject({ tts: 'google', googleKeySet: true, googleKeyRejected: false, googleVoice: 'tr-TR-Wavenet-A', keySaved: false })
    expect(textOf(saved)).not.toContain(GOOGLE)
    expect(textOf(await api.getVoiceSettings())).not.toContain(GOOGLE)
    expect(textOf(await api.getVoiceStatus())).not.toContain(GOOGLE)
    for (const url of googleServer.urls) expect(url).not.toContain('key=')
  })

  it.each([
    ['a key Google does not accept', 'AIza-wrong', {}, 'invalid_input', 'bad_key'],
    ['a key whose project has the API off', GOOGLE_DISABLED, {}, 'invalid_input', 'api_disabled'],
    ['any key while offline', GOOGLE, { google: 'offline' }, 'not_ready', 'offline'],
  ] as const)('%s is refused, leaves no file and is never named in the error', async (_, key, server, code, message) => {
    const { api, root } = await setup({ server: { tts: 'ok', ...server } })
    const failure = await api.saveGoogleKey({ key }).catch((error: unknown) => error)
    expect(failure).toMatchObject({ code, message })
    expect(textOf(failure)).not.toContain(key)
    expect(await readdir(join(root, 'secrets')).catch(() => [])).toEqual([])
    expect(await api.getVoiceSettings()).toMatchObject({ tts: 'mac', googleKeySet: false, googleVoice: null })
  })

  it('a key over its quota is still saved', async () => {
    const { api, root } = await setup({ server: { tts: 'ok', google: 'quota' } })
    expect(await api.saveGoogleKey({ key: GOOGLE })).toMatchObject({ tts: 'google', googleKeySet: true })
    expect(await readdir(join(root, 'secrets'))).toEqual(['google.key'])
  })

  it('a key whose project has billing off keeps a Google voice, so clips fall back to the Mac voice with the notice', async () => {
    const { api } = await setup({ server: { tts: 'ok', google: 'billing' } })
    expect(await api.saveGoogleKey({ key: GOOGLE })).toMatchObject({ tts: 'google', googleVoice: 'tr-TR-Wavenet-A' })
    expect(await api.speak({ text: 'Merhaba', lang: 'tr' })).toEqual({ url: expect.stringMatching(/^allemni-audio:/), fellBack: 'quota', fellBackFrom: 'google' })
    expect((await api.getVoiceStatus()).tts).toMatchObject({ provider: 'google' })
  })

  it('a saved key Google stops accepting is reported as rejected, without naming it', async () => {
    const { api, secrets } = await setup()
    await api.saveGoogleKey({ key: GOOGLE })
    secrets.save('google', 'AIza-revoked')
    const settings = await api.getVoiceSettings()
    expect(settings).toMatchObject({ googleKeySet: true, googleKeyRejected: true })
    expect(textOf(settings)).not.toContain('AIza-revoked')
  })

  it('choosing Google without a key is invalid', async () => {
    const { api } = await setup()
    await expect(api.setVoiceSettings({ tts: 'google' })).rejects.toMatchObject({ code: 'invalid_input' })
  })

  it('a Google voice can be chosen, and switching providers keeps each one’s voice', async () => {
    const { api } = await setup()
    await api.saveElevenLabsKey({ key: GOOD })
    await api.saveGoogleKey({ key: GOOGLE })
    expect(await api.setVoiceSettings({ googleVoice: 'tr-TR-Wavenet-B' })).toMatchObject({ tts: 'google', googleVoice: 'tr-TR-Wavenet-B', ttsVoiceId: 'ayse' })
    expect(await api.setVoiceSettings({ tts: 'elevenlabs' })).toMatchObject({ tts: 'elevenlabs', ttsVoiceId: 'ayse', googleVoice: 'tr-TR-Wavenet-B' })
    expect(await api.setVoiceSettings({ tts: 'google' })).toMatchObject({ tts: 'google', googleVoice: 'tr-TR-Wavenet-B' })
  })

  it('saving the Google key again keeps the chosen voice', async () => {
    const { api } = await setup()
    await api.saveGoogleKey({ key: GOOGLE })
    await api.setVoiceSettings({ googleVoice: 'tr-TR-Wavenet-B' })
    expect(await api.saveGoogleKey({ key: GOOGLE })).toMatchObject({ googleVoice: 'tr-TR-Wavenet-B' })
  })

  it('removing the ElevenLabs key while Google is chosen keeps Google', async () => {
    const { api } = await setup()
    await api.saveElevenLabsKey({ key: GOOD })
    await api.saveGoogleKey({ key: GOOGLE })
    expect(await api.clearElevenLabsKey()).toMatchObject({ tts: 'google', googleVoice: 'tr-TR-Wavenet-A', keySaved: false, ttsVoiceId: null })
  })

  it('removing the Google key while ElevenLabs is chosen keeps ElevenLabs and speech input', async () => {
    const { api, root } = await setup()
    await api.saveGoogleKey({ key: GOOGLE })
    await api.saveElevenLabsKey({ key: GOOD })
    await api.setVoiceSettings({ stt: 'elevenlabs' })
    expect(await api.clearGoogleKey()).toMatchObject({ tts: 'elevenlabs', stt: 'elevenlabs', ttsVoiceId: 'ayse', googleKeySet: false, googleVoice: null })
    expect(await readdir(join(root, 'secrets'))).toEqual(['elevenlabs.key'])
  })

  it('removing the Google key while Google is chosen goes back to the Mac voice', async () => {
    const { api } = await setup()
    await api.saveGoogleKey({ key: GOOGLE })
    expect(await api.clearGoogleKey()).toMatchObject({ tts: 'mac', googleKeySet: false, googleVoice: null })
  })

  it('lists the Turkish Google voices; without a key the list is empty', async () => {
    const { api } = await setup()
    expect(await api.listGoogleVoices()).toEqual([])
    await api.saveGoogleKey({ key: GOOGLE })
    expect((await api.listGoogleVoices()).map((v) => v.id)).toEqual(['tr-TR-Wavenet-A', 'tr-TR-Wavenet-B'])
  })

  it('previews a Google voice at the learner’s speed as a paced clip', async () => {
    const { api, googleServer } = await setup()
    await api.saveGoogleKey({ key: GOOGLE })
    await api.updateSettings({ voiceRate: 0.75 })
    expect(await api.previewGoogleVoice({ voiceName: 'tr-TR-Wavenet-B' })).toEqual({
      url: expect.stringMatching(/^allemni-audio:\/\/clip\/[0-9a-f]{64}\.m4a$/),
      paced: true,
    })
    expect(googleServer.ttsCalls).toEqual([{ name: 'tr-TR-Wavenet-B', speakingRate: 0.75, text: 'Merhaba, nasılsın? Bugün hava çok güzel.' }])
  })
})

describe('speaking with Google', () => {
  it('speaks with the chosen Google voice; the same text twice is one call', async () => {
    const { api, googleServer, say } = await setup()
    await api.saveGoogleKey({ key: GOOGLE })
    const first = await api.speak({ text: 'Merhaba', lang: 'tr' })
    expect(first).toEqual({ url: expect.stringMatching(/^allemni-audio:/), paced: true })
    expect(await api.speak({ text: 'Merhaba', lang: 'tr' })).toEqual(first)
    expect(googleServer.ttsCalls).toEqual([{ name: 'tr-TR-Wavenet-A', speakingRate: 1, text: 'Merhaba' }])
    expect(say.spoken).toEqual([])
    expect((await api.getVoiceStatus()).tts).toEqual({ lang: 'tr', voice: 'tr-TR-Wavenet-A', provider: 'google' })
  })

  it('a new speed is a new clip at that speed', async () => {
    const { api, googleServer } = await setup()
    await api.saveGoogleKey({ key: GOOGLE })
    const normal = await api.speak({ text: 'Merhaba', lang: 'tr' })
    await api.updateSettings({ voiceRate: 0.75 })
    expect(await api.speak({ text: 'Merhaba', lang: 'tr' })).not.toEqual(normal)
    expect(googleServer.ttsCalls.map((c) => c.speakingRate)).toEqual([1, 0.75])
  })

  it.each([
    ['quota', 'quota'],
    ['offline', 'offline'],
  ] as const)('%s: the clip still plays, unpaced, from the Mac voice, and says why', async (google, fellBack) => {
    const { api, server, say } = await setup()
    await api.saveGoogleKey({ key: GOOGLE })
    await api.updateSettings({ voiceRate: 0.75 })
    server.google = google
    expect(await api.speak({ text: 'Merhaba', lang: 'tr' })).toEqual({ url: expect.stringMatching(/^allemni-audio:/), fellBack, fellBackFrom: 'google' })
    expect(say.spoken).toEqual(['Yelda'])
  })

  it('a revoked key: the clip plays from the Mac voice as a key not accepted', async () => {
    const { api, secrets } = await setup()
    await api.saveGoogleKey({ key: GOOGLE })
    secrets.save('google', 'AIza-revoked')
    expect(await api.speak({ text: 'Merhaba', lang: 'tr' })).toMatchObject({ fellBack: 'bad_key', fellBackFrom: 'google' })
  })

  it('a Google failure with no Mac voice installed is voice_missing, not silence', async () => {
    const { api, server } = await setup({ voices: 'Alex                en_US    # Hi.' })
    await api.saveGoogleKey({ key: GOOGLE })
    server.google = 'quota'
    expect(await api.speak({ text: 'Merhaba', lang: 'tr' })).toEqual({ url: null, reason: 'voice_missing' })
  })
})

/** 16 kHz mono 16-bit PCM of silence, the shape the recorder sends. */
function wav16k(seconds: number): Uint8Array<ArrayBuffer> {
  const dataBytes = 16000 * seconds * 2
  const buf = new Uint8Array(44 + dataBytes)
  const v = new DataView(buf.buffer)
  const ascii = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  ascii(0, 'RIFF')
  v.setUint32(4, 36 + dataBytes, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, 16000, true)
  v.setUint32(28, 32000, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  ascii(36, 'data')
  v.setUint32(40, dataBytes, true)
  return buf
}

/** A whisper that is installed with its model, hearing "Merhaba". */
function readyWhisper() {
  const transcribe = vi.fn(async () => ({ text: 'Merhaba' }))
  const whisper: Stt = { status: () => 'ready', transcribe, downloadModel: async () => 'failed' }
  return { whisper, transcribe }
}

describe('speech input', () => {
  it('with whisper missing and no key, nothing can transcribe', async () => {
    const { api, remote } = await setup()
    expect(await api.getVoiceStatus()).toMatchObject({ stt: 'not_installed', sttReady: false })
    expect(await api.transcribe({ audio: wav16k(1) })).toEqual({ text: null, reason: 'not_ready' })
    expect(remote.sttCalls).toEqual([])
  })

  it('whisper chosen but missing, with a key saved: Scribe transcribes and says so', async () => {
    const { api, remote } = await setup()
    await api.saveElevenLabsKey({ key: GOOD })
    expect(await api.getVoiceSettings()).toMatchObject({ stt: 'whisper' })
    expect(await api.getVoiceStatus()).toMatchObject({ stt: 'not_installed', sttReady: true })
    const audio = wav16k(1)
    expect(await api.transcribe({ audio })).toEqual({ text: 'Bir çay lütfen', provider: 'elevenlabs' })
    expect(remote.sttCalls).toEqual([audio])
  })

  it('whisper chosen and ready: whisper transcribes, nothing goes to ElevenLabs', async () => {
    const { whisper } = readyWhisper()
    const { api, remote } = await setup({ whisper })
    await api.saveElevenLabsKey({ key: GOOD })
    expect(await api.transcribe({ audio: wav16k(1) })).toEqual({ text: 'Merhaba', provider: 'whisper' })
    expect(remote.sttCalls).toEqual([])
  })

  it('Scribe chosen: Scribe transcribes even with whisper ready', async () => {
    const { whisper, transcribe } = readyWhisper()
    const { api } = await setup({ whisper })
    await api.saveElevenLabsKey({ key: GOOD })
    expect(await api.setVoiceSettings({ stt: 'elevenlabs' })).toMatchObject({ stt: 'elevenlabs' })
    expect(await api.transcribe({ audio: wav16k(1) })).toEqual({ text: 'Bir çay lütfen', provider: 'elevenlabs' })
    expect(transcribe).not.toHaveBeenCalled()
  })

  it('Scribe over its quota with no whisper: says quota, so the learner can retry the same recording', async () => {
    const { api, remote } = await setup({ server: { tts: 'ok', stt: 'quota' } })
    await api.saveElevenLabsKey({ key: GOOD })
    const audio = wav16k(1)
    expect(await api.transcribe({ audio })).toEqual({ text: null, reason: 'quota' })
    expect(await api.transcribe({ audio })).toEqual({ text: null, reason: 'quota' })
    expect(remote.sttCalls).toEqual([audio, audio])
  })

  it('Scribe offline with whisper ready: whisper takes over', async () => {
    const { whisper } = readyWhisper()
    const { api } = await setup({ whisper, server: { tts: 'ok', stt: 'offline' } })
    await api.saveElevenLabsKey({ key: GOOD })
    await api.setVoiceSettings({ stt: 'elevenlabs' })
    expect(await api.transcribe({ audio: wav16k(1) })).toEqual({ text: 'Merhaba', provider: 'whisper' })
  })

  it('a WAV that is not the recorder’s shape is never sent', async () => {
    const { api, remote } = await setup()
    await api.saveElevenLabsKey({ key: GOOD })
    expect(await api.transcribe({ audio: new Uint8Array([1, 2, 3]) })).toEqual({ text: null, reason: 'bad_audio' })
    expect(remote.sttCalls).toEqual([])
  })
})
