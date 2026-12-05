import { describe, expect, it, vi } from 'vitest'
import { guardHost } from './elevenlabs'
import { createGoogleTts, GOOGLE_TTS_HOST, googleErrorFor, NO_GOOGLE_TTS } from './google'

const KEY = 'AIza-test-0123456789'

type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>

function fakeFetch(handler: Handler) {
  const calls: { url: URL; init: RequestInit }[] = []
  const fetch = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    calls.push({ url, init })
    return handler(url, init)
  }) as unknown as typeof globalThis.fetch
  return { fetch, calls }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const header = (init: RequestInit, name: string) => new Headers(init.headers).get(name)
const googleError = (code: number, status: string, reason?: string, message = 'nope') =>
  json({ error: { code, status, message, details: reason ? [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason }] : [] } }, code)

const MP3 = new Uint8Array([0xff, 0xfb, 0x90, 0x00, 7])
const audio = () => json({ audioContent: Buffer.from(MP3).toString('base64') })

function client(handler: Handler, key: string | null = KEY) {
  const fake = fakeFetch(handler)
  return { ...fake, google: createGoogleTts({ key: () => key, fetch: fake.fetch }) }
}

describe('Google tts', () => {
  it('posts the text, voice and speaking rate with the key in a header, never in the url', async () => {
    const { google, calls } = client(audio)
    expect(await google.tts('Merhaba', 'tr-TR-Wavenet-B', 0.75)).toEqual({ mp3: MP3, paced: true })

    const [call] = calls
    expect(call?.url.href).toBe(`https://${GOOGLE_TTS_HOST}/v1/text:synthesize`)
    expect(call?.url.href).not.toContain('key=')
    expect(call?.init.method).toBe('POST')
    expect(header(call?.init ?? {}, 'x-goog-api-key')).toBe(KEY)
    expect(JSON.parse(String(call?.init.body))).toEqual({
      input: { text: 'Merhaba' },
      voice: { languageCode: 'tr-TR', name: 'tr-TR-Wavenet-B' },
      audioConfig: { audioEncoding: 'MP3', speakingRate: 0.75 },
    })
  })

  // Verified 2026-11-14 at docs.cloud.google.com/text-to-speech/docs/chirp3-hd: Chirp 3: HD takes speaking_rate (0.25–2.0).
  it('a Chirp3-HD voice takes the speaking rate too, so its clip is paced', async () => {
    const { google, calls } = client(audio)
    expect(await google.tts('Merhaba', 'tr-TR-Chirp3-HD-Achernar', 0.75)).toEqual({ mp3: MP3, paced: true })
    expect(JSON.parse(String(calls[0]?.init.body)).audioConfig).toEqual({ audioEncoding: 'MP3', speakingRate: 0.75 })
  })

  it.each([
    ['400 API_KEY_INVALID', () => googleError(400, 'INVALID_ARGUMENT', 'API_KEY_INVALID'), 'bad_key'],
    ['401', () => googleError(401, 'UNAUTHENTICATED'), 'bad_key'],
    ['403 PERMISSION_DENIED', () => googleError(403, 'PERMISSION_DENIED'), 'bad_key'],
    ['403 SERVICE_DISABLED', () => googleError(403, 'PERMISSION_DENIED', 'SERVICE_DISABLED'), 'api_disabled'],
    ['403 BILLING_DISABLED', () => googleError(403, 'PERMISSION_DENIED', 'BILLING_DISABLED'), 'quota'],
    ['429', () => googleError(429, 'RESOURCE_EXHAUSTED', 'RATE_LIMIT_EXCEEDED'), 'quota'],
    ['500', () => new Response('oops', { status: 500 }), 'failed'],
    ['400 for a bad voice name', () => googleError(400, 'INVALID_ARGUMENT'), 'failed'],
  ] as const)('%s → %s', async (_, respond, error) => {
    const { google } = client(respond)
    expect(await google.tts('Merhaba', 'tr-TR-Wavenet-B', 1)).toEqual({ error })
  })

  it('a 200 without audioContent is failed', async () => {
    const { google } = client(() => json({}))
    expect(await google.tts('Merhaba', 'tr-TR-Wavenet-B', 1)).toEqual({ error: 'failed' })
  })

  it('a network error is offline', async () => {
    const { google } = client(() => Promise.reject(new TypeError('fetch failed')))
    expect(await google.tts('Merhaba', 'tr-TR-Wavenet-B', 1)).toEqual({ error: 'offline' })
  })

  it('without a key it asks nothing', async () => {
    const { google, fetch } = client(audio, null)
    expect(await google.tts('Merhaba', 'tr-TR-Wavenet-B', 1)).toEqual({ error: 'no_key' })
    expect(await google.voices()).toEqual({ error: 'no_key' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('NO_GOOGLE_TTS is always no_key', async () => {
    expect(await NO_GOOGLE_TTS.tts('Merhaba', 'tr-TR-Wavenet-B', 1)).toEqual({ error: 'no_key' })
    expect(await NO_GOOGLE_TTS.voices('AIza')).toEqual({ error: 'no_key' })
  })

  it('never puts the key in what it returns', async () => {
    const { google } = client(() => googleError(400, 'INVALID_ARGUMENT', 'API_KEY_INVALID', `API key not valid: ${KEY}`))
    expect(JSON.stringify(await google.tts('Merhaba', 'tr-TR-Wavenet-B', 1))).not.toContain(KEY)
    expect(JSON.stringify(await google.voices())).not.toContain(KEY)
  })

  it('refuses a redirect, so the key header cannot travel to another host', async () => {
    const { google, calls } = client(audio)
    await google.tts('Merhaba', 'tr-TR-Wavenet-B', 1)
    expect(calls[0]?.init.redirect).toBe('error')
  })
})

describe('guardHost for Google', () => {
  it('allows only https://texttospeech.googleapis.com', async () => {
    const fake = fakeFetch(() => new Response('{}'))
    const guarded = guardHost(fake.fetch, GOOGLE_TTS_HOST)
    await expect(guarded('https://api.elevenlabs.io/v1/voices', {})).rejects.toThrow(/not allowed/)
    await expect(guarded(`http://${GOOGLE_TTS_HOST}/v1/voices`, {})).rejects.toThrow(/not allowed/)
    expect(fake.fetch).not.toHaveBeenCalled()
    await guarded(`https://${GOOGLE_TTS_HOST}/v1/voices`, {})
    expect(fake.calls[0]?.init.redirect).toBe('error')
  })
})

describe('googleErrorFor', () => {
  it('reads an unparseable body by status', async () => {
    expect(await googleErrorFor(new Response('<html>', { status: 429 }))).toEqual({ error: 'quota' })
    expect(await googleErrorFor(new Response('<html>', { status: 403 }))).toEqual({ error: 'bad_key' })
    expect(await googleErrorFor(new Response('<html>', { status: 503 }))).toEqual({ error: 'failed' })
  })

  it('reads accessNotConfigured as the API not enabled', async () => {
    const res = json({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'x', errors: [{ reason: 'accessNotConfigured' }] } }, 403)
    expect(await googleErrorFor(res)).toEqual({ error: 'api_disabled' })
  })
})

describe('Google voices', () => {
  const VOICES = {
    voices: [
      { languageCodes: ['tr-TR'], name: 'tr-TR-Standard-A', ssmlGender: 'FEMALE', naturalSampleRateHertz: 24000 },
      { languageCodes: ['tr-TR'], name: 'tr-TR-Wavenet-B', ssmlGender: 'MALE', naturalSampleRateHertz: 24000 },
      { languageCodes: ['en-US'], name: 'en-US-Wavenet-A', ssmlGender: 'MALE', naturalSampleRateHertz: 24000 },
      { languageCodes: ['tr-TR'], name: 'tr-TR-Chirp3-HD-Achernar', ssmlGender: 'FEMALE', naturalSampleRateHertz: 24000 },
      { languageCodes: ['tr-TR'], name: 'tr-TR-Wavenet-A', ssmlGender: 'FEMALE', naturalSampleRateHertz: 24000 },
      { languageCodes: ['tr-TR'], name: 'tr-TR-Neural2-C', ssmlGender: 'SSML_VOICE_GENDER_UNSPECIFIED', naturalSampleRateHertz: 24000 },
      { languageCodes: ['tr-TR'], name: 'tr-TR-Studio-X', ssmlGender: 'NEUTRAL', naturalSampleRateHertz: 24000 },
    ],
  }

  it('lists only Turkish voices, by tier then name, with gender', async () => {
    const { google, calls } = client(() => json(VOICES))
    expect(await google.voices()).toEqual([
      { id: 'tr-TR-Chirp3-HD-Achernar', tier: 'chirp3-hd', variant: 'Achernar', gender: 'female' },
      { id: 'tr-TR-Neural2-C', tier: 'neural2', variant: 'C', gender: null },
      { id: 'tr-TR-Wavenet-A', tier: 'wavenet', variant: 'A', gender: 'female' },
      { id: 'tr-TR-Wavenet-B', tier: 'wavenet', variant: 'B', gender: 'male' },
      { id: 'tr-TR-Standard-A', tier: 'standard', variant: 'A', gender: 'female' },
      { id: 'tr-TR-Studio-X', tier: 'other', variant: 'Studio-X', gender: null },
    ])
    expect(calls[0]?.url.pathname).toBe('/v1/voices')
    expect(calls[0]?.url.searchParams.get('languageCode')).toBe('tr-TR')
    expect(calls[0]?.url.searchParams.has('key')).toBe(false)
    expect(header(calls[0]?.init ?? {}, 'x-goog-api-key')).toBe(KEY)
  })

  it('is fetched once per stored key', async () => {
    let key = KEY
    const fake = fakeFetch(() => json(VOICES))
    const google = createGoogleTts({ key: () => key, fetch: fake.fetch })
    await google.voices()
    await google.voices()
    expect(fake.fetch).toHaveBeenCalledTimes(1)
    key = 'AIza-other'
    await google.voices()
    expect(fake.fetch).toHaveBeenCalledTimes(2)
  })

  it('a failed listing is not remembered', async () => {
    let fail = true
    const { google, fetch } = client(() => (fail ? googleError(429, 'RESOURCE_EXHAUSTED') : json(VOICES)))
    expect(await google.voices()).toEqual({ error: 'quota' })
    fail = false
    expect(await google.voices()).toHaveLength(6)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('with a key, checks that key instead of the stored one, every time', async () => {
    const { google, calls } = client(() => json(VOICES), null)
    expect(await google.voices('AIza-new')).toHaveLength(6)
    await google.voices('AIza-new')
    expect(calls).toHaveLength(2)
    expect(header(calls[0]?.init ?? {}, 'x-goog-api-key')).toBe('AIza-new')
  })

  it('a bad key is bad_key', async () => {
    const { google } = client(() => googleError(400, 'INVALID_ARGUMENT', 'API_KEY_INVALID'))
    expect(await google.voices('bad')).toEqual({ error: 'bad_key' })
  })
})
