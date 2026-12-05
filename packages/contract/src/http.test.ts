import { describe, expect, test } from 'vitest'
import { ApiError, apiFromHttp, METHODS, type AppEvent } from './index'

const baseUrl = 'https://mac.tailnet.ts.net'

function envelopeResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

class FakeEventSource {
  static last: FakeEventSource | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  closed = false
  constructor(readonly url: string) {
    FakeEventSource.last = this
  }
  close() {
    this.closed = true
  }
}

function setup(respond: () => Response) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetch = async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return respond()
  }
  const api = apiFromHttp({
    baseUrl,
    fetch: fetch as unknown as typeof globalThis.fetch,
    EventSource: FakeEventSource as unknown as typeof globalThis.EventSource,
  })
  const onlyCall = () => {
    expect(calls).toHaveLength(1)
    return calls[0] as { url: string; init: RequestInit }
  }
  return { api, onlyCall }
}

const review = {
  submissionId: '6f1c2b0e-8a4d-4c3e-9b7a-1d2e3f4a5b6c',
  cardId: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  outcome: { correct: true, hintsUsed: 0, attempts: 1 },
}

describe('apiFromHttp', () => {
  test('exposes every method', () => {
    const { api } = setup(() => envelopeResponse({ ok: true, data: null }))
    for (const method of METHODS) expect(typeof api[method]).toBe('function')
  })

  test('posts JSON input to /api/<method> with the CSRF header and unwraps the envelope', async () => {
    const { api, onlyCall } = setup(() => envelopeResponse({ ok: true, data: { duplicate: false, nextDue: '2026-11-13' } }))

    await expect(api.submitReview(review)).resolves.toEqual({ duplicate: false, nextDue: '2026-11-13' })

    const { url, init } = onlyCall()
    expect(url).toBe(`${baseUrl}/api/submitReview`)
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Allemni': '1' },
    })
    expect(JSON.parse(init.body as string)).toEqual(review)
  })

  test('a method without input sends no body', async () => {
    const { api, onlyCall } = setup(() => envelopeResponse({ ok: true, data: { user: null } }))
    await api.getAppState()
    const { url, init } = onlyCall()
    expect(url).toBe(`${baseUrl}/api/getAppState`)
    expect(init.body).toBeUndefined()
  })

  test('throws ApiError with the server code', async () => {
    const { api } = setup(() =>
      envelopeResponse({ ok: false, error: { code: 'invalid_input', message: 'bad', issues: ['cardId'] } }, 400),
    )
    const error = await api.submitReview(review).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'invalid_input', issues: ['cardId'] })
  })

  test('HTTP 401 is unauthorized', async () => {
    const { api } = setup(() => new Response('', { status: 401 }))
    await expect(api.getAppState()).rejects.toMatchObject({ name: 'ApiError', code: 'unauthorized' })
  })

  test('a non-envelope error response is internal and names the status', async () => {
    const { api } = setup(() => new Response('Too Many Requests', { status: 429 }))
    await expect(api.getAppState()).rejects.toMatchObject({ name: 'ApiError', code: 'internal', message: expect.stringContaining('429') })
  })

  test('transcribe posts raw WAV bytes to /stt', async () => {
    const { api, onlyCall } = setup(() => envelopeResponse({ ok: true, data: { text: 'Merhaba' } }))
    const audio = new Uint8Array([82, 73, 70, 70, 0, 1, 2, 3])

    await expect(api.transcribe({ audio, lang: 'tr' })).resolves.toEqual({ text: 'Merhaba' })

    const { url, init } = onlyCall()
    expect(url).toBe(`${baseUrl}/stt?lang=tr`)
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'audio/wav', 'X-Allemni': '1' },
    })
    expect(new Uint8Array(init.body as Uint8Array)).toEqual(audio)
  })

  test('transcribe without lang leaves the language to the server', async () => {
    const { api, onlyCall } = setup(() => envelopeResponse({ ok: true, data: { text: null, reason: 'not_ready' } }))
    await expect(api.transcribe({ audio: new Uint8Array(4) })).resolves.toEqual({ text: null, reason: 'not_ready' })
    expect(onlyCall().url).toBe(`${baseUrl}/stt`)
  })

  test('onEvent delivers parsed events from /events and closes', () => {
    const { api } = setup(() => envelopeResponse({ ok: true, data: null }))
    const events: AppEvent[] = []

    const close = api.onEvent((e) => events.push(e))
    const source = FakeEventSource.last
    if (!source) throw new Error('no EventSource opened')
    expect(source.url).toBe(`${baseUrl}/events`)

    source.onmessage?.({ data: JSON.stringify({ type: 'data.changed', scope: 'session' }) })
    source.onmessage?.({ data: JSON.stringify({ type: 'stt.download', done: 5, total: 10, status: 'running' }) })
    expect(events).toEqual([
      { type: 'data.changed', scope: 'session' },
      { type: 'stt.download', done: 5, total: 10, status: 'running' },
    ])

    close()
    expect(source.closed).toBe(true)
  })
})
