import { describe, expect, it, vi } from 'vitest'
import { createSimli, MAX_IDLE_S, MAX_SESSION_S, SIMLI_HOST } from './simli'

const KEY = 'simli_test_0123456789'
const FACE = '14c60d62-6ebf-424d-b626-1f4f91c33b04'
const ICE = [{ urls: ['turn:turn.example:443'], username: 'u', credential: 'c' }]

type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>

function client(handler: Handler, key: string | null = KEY) {
  const calls: { url: URL; init: RequestInit }[] = []
  const fetch = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    calls.push({ url, init })
    return handler(url, init)
  }) as unknown as typeof globalThis.fetch
  return { calls, simli: createSimli({ key: () => key, fetch }) }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('Simli token', () => {
  it('posts the face with short idle and session limits, the key in its header', async () => {
    const { simli, calls } = client(() => json({ session_token: 'tok', warnings: [] }))
    expect(await simli.token(FACE)).toEqual({ token: 'tok' })
    const [call] = calls
    expect(call?.url.href).toBe(`https://${SIMLI_HOST}/compose/token`)
    expect(call?.init.method).toBe('POST')
    expect(new Headers(call?.init.headers).get('x-simli-api-key')).toBe(KEY)
    expect(call?.init.redirect).toBe('error')
    expect(JSON.parse(String(call?.init.body))).toEqual({ faceId: FACE, handleSilence: true, maxIdleTime: MAX_IDLE_S, maxSessionLength: MAX_SESSION_S })
  })

  it.each([
    ['401', () => json({ detail: 'Invalid API key' }, 401), 'bad_key'],
    ['403 for another account’s face', () => json({ detail: 'FACE_NOT_ALLOWED' }, 403), 'face'],
    ['410 for a retired face', () => json({ error: 'LEGACY_FACE_RETIRED' }, 410), 'face'],
    ['402', () => json({ detail: 'Payment required' }, 402), 'quota'],
    ['422 out of minutes', () => json({ detail: 'Your account is out of minutes' }, 422), 'quota'],
    ['500', () => new Response('oops', { status: 500 }), 'failed'],
    ['a body without a token', () => json({ warnings: [] }), 'failed'],
  ] as const)('%s → %s', async (_, respond, error) => {
    const { simli } = client(respond)
    expect(await simli.token(FACE)).toEqual({ error })
  })

  it('is offline when the request throws, and fetches nothing without a key', async () => {
    expect(await client(() => Promise.reject(new TypeError('fetch failed'))).simli.token(FACE)).toEqual({ error: 'offline' })
    const { simli, calls } = client(() => json({}), null)
    expect(await simli.token(FACE)).toEqual({ error: 'no_key' })
    expect(calls).toHaveLength(0)
  })
})

describe('Simli ICE servers', () => {
  it('lists them with the stored key, or with a key being checked', async () => {
    const { simli, calls } = client(() => json(ICE))
    expect(await simli.iceServers()).toEqual(ICE)
    expect(await simli.iceServers('other_key_0123')).toEqual(ICE)
    expect(calls[0]?.url.href).toBe(`https://${SIMLI_HOST}/compose/ice`)
    expect(new Headers(calls[1]?.init.headers).get('x-simli-api-key')).toBe('other_key_0123')
  })

  it('refuses an empty list and maps a refused key', async () => {
    expect(await client(() => json([])).simli.iceServers()).toEqual({ error: 'failed' })
    expect(await client(() => json({ detail: 'nope' }, 401)).simli.iceServers()).toEqual({ error: 'bad_key' })
  })
})
