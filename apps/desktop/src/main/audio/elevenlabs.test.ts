import { describe, expect, it, vi } from 'vitest'
import { createElevenLabs, ELEVENLABS_HOST, guardHost } from './elevenlabs'

const KEY = 'sk_test_0123456789'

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

function client(handler: Handler, key: string | null = KEY) {
  const fake = fakeFetch(handler)
  return { ...fake, eleven: createElevenLabs({ key: () => key, fetch: fake.fetch }) }
}

describe('ElevenLabs tts', () => {
  it('posts the text and model with the key header and returns the mp3 bytes', async () => {
    const { eleven, calls } = client(() => new Response(new Uint8Array([0xff, 0xfb, 1, 2])))
    expect(await eleven.tts('Merhaba', 'voice1', 'eleven_multilingual_v2')).toEqual(new Uint8Array([0xff, 0xfb, 1, 2]))

    const [call] = calls
    expect(call?.url.href).toBe(`https://${ELEVENLABS_HOST}/v1/text-to-speech/voice1?output_format=mp3_44100_128`)
    expect(call?.init.method).toBe('POST')
    expect(header(call?.init ?? {}, 'xi-api-key')).toBe(KEY)
    expect(JSON.parse(String(call?.init.body))).toEqual({ text: 'Merhaba', model_id: 'eleven_multilingual_v2' })
  })

  it('asks for Turkish on a model that takes a language code', async () => {
    const { eleven, calls } = client(() => new Response(new Uint8Array([1])))
    await eleven.tts('Merhaba', 'voice1', 'eleven_flash_v2_5')
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ text: 'Merhaba', model_id: 'eleven_flash_v2_5', language_code: 'tr' })
  })

  it('keeps a voice id to one path segment', async () => {
    const { eleven, calls } = client(() => new Response(new Uint8Array([1])))
    await eleven.tts('Merhaba', '../../v1/user', 'eleven_multilingual_v2')
    expect(calls[0]?.url.pathname).toBe('/v1/text-to-speech/..%2F..%2Fv1%2Fuser')
  })

  it.each([
    ['401', () => json({ detail: { status: 'invalid_api_key' } }, 401), 'bad_key'],
    ['401 with quota_exceeded', () => json({ detail: { status: 'quota_exceeded', message: 'This request exceeds your quota' } }, 401), 'quota'],
    ['429 with quota_exceeded', () => json({ detail: { status: 'quota_exceeded' } }, 429), 'quota'],
    ['429 for too many requests', () => json({ detail: { status: 'too_many_concurrent_requests' } }, 429), 'failed'],
    ['500', () => new Response('oops', { status: 500 }), 'failed'],
  ] as const)('%s → %s', async (_, respond, error) => {
    const { eleven } = client(respond)
    expect(await eleven.tts('Merhaba', 'voice1', 'eleven_multilingual_v2')).toEqual({ error })
  })

  it('a network error is offline', async () => {
    const { eleven } = client(() => Promise.reject(new TypeError('fetch failed')))
    expect(await eleven.tts('Merhaba', 'voice1', 'eleven_multilingual_v2')).toEqual({ error: 'offline' })
  })

  it('without a key it asks nothing', async () => {
    const { eleven, fetch } = client(() => new Response(new Uint8Array([1])), null)
    expect(await eleven.tts('Merhaba', 'voice1', 'eleven_multilingual_v2')).toEqual({ error: 'no_key' })
    expect(await eleven.usage()).toEqual({ error: 'no_key' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('never puts the key in what it returns', async () => {
    const { eleven } = client(() => json({ detail: { status: 'invalid_api_key', message: `Invalid key ${KEY}` } }, 401))
    expect(JSON.stringify(await eleven.tts('Merhaba', 'voice1', 'eleven_multilingual_v2'))).not.toContain(KEY)
  })
})

describe('guardHost', () => {
  it('refuses a host other than api.elevenlabs.io without calling fetch', async () => {
    const fake = fakeFetch(() => new Response('{}'))
    const guarded = guardHost(fake.fetch)
    await expect(guarded('https://evil.example/v1/voices', {})).rejects.toThrow(/not allowed/)
    await expect(guarded('http://api.elevenlabs.io/v1/voices', {})).rejects.toThrow(/not allowed/)
    expect(fake.fetch).not.toHaveBeenCalled()
  })

  it('never follows a redirect, so the key cannot travel to another host', async () => {
    const fake = fakeFetch(() => new Response('{}'))
    await guardHost(fake.fetch)(`https://${ELEVENLABS_HOST}/v1/voices`, {})
    expect(fake.calls[0]?.init.redirect).toBe('error')
  })
})

describe('ElevenLabs usage, voices and stt', () => {
  it('usage reads the subscription counts', async () => {
    const { eleven, calls } = client(() => json({ character_count: 12_400, character_limit: 30_000, tier: 'starter' }))
    expect(await eleven.usage()).toEqual({ used: 12_400, limit: 30_000 })
    expect(calls[0]?.url.pathname).toBe('/v1/user/subscription')
  })

  it('usage can check a key before it is stored', async () => {
    const { eleven, calls } = client(() => json({ character_count: 0, character_limit: 10_000 }), null)
    expect(await eleven.usage('sk_new')).toEqual({ used: 0, limit: 10_000 })
    expect(header(calls[0]?.init ?? {}, 'xi-api-key')).toBe('sk_new')
  })

  it('usage with a revoked key is bad_key', async () => {
    const { eleven } = client(() => json({ detail: { status: 'invalid_api_key' } }, 401))
    expect(await eleven.usage()).toEqual({ error: 'bad_key' })
  })

  it('voices lists Turkish library voices first, then the learner’s own, once each', async () => {
    const { eleven, calls } = client((url) =>
      url.pathname === '/v1/shared-voices'
        ? json({ voices: [{ voice_id: 'tr1', name: 'Ayşe', accent: 'istanbul', language: 'tr', public_owner_id: 'o', preview_url: 'https://x/p.mp3' }] })
        : json({ voices: [{ voice_id: 'own1', name: 'My voice', labels: { accent: 'turkish' } }, { voice_id: 'tr1', name: 'Ayşe', labels: {} }] }),
    )
    expect(await eleven.voices()).toEqual([
      { id: 'tr1', name: 'Ayşe', accent: 'istanbul', previewUrl: null },
      { id: 'own1', name: 'My voice', accent: 'turkish', previewUrl: null },
    ])
    expect(calls.find((c) => c.url.pathname === '/v1/shared-voices')?.url.searchParams.get('language')).toBe('tr')
  })

  it('voices is empty when ElevenLabs cannot be reached', async () => {
    const { eleven } = client(() => Promise.reject(new TypeError('fetch failed')))
    expect(await eleven.voices()).toEqual([])
  })

  it('stt posts the wav as multipart with the model and language', async () => {
    const { eleven, calls } = client(() => json({ text: ' Merhaba ', language_code: 'tr' }))
    expect(await eleven.stt(new Uint8Array([82, 73, 70, 70]), 'tr')).toBe('Merhaba')
    const body = calls[0]?.init.body
    expect(body).toBeInstanceOf(FormData)
    const form = body as FormData
    expect(form.get('model_id')).toBe('scribe_v2')
    expect(form.get('language_code')).toBe('tr')
    expect(form.get('file')).toBeInstanceOf(Blob)
    expect(calls[0]?.url.pathname).toBe('/v1/speech-to-text')
  })
})
