import type { AllemniApi } from './api'
import { ApiError, unwrap, type Envelope, type AllemniClient } from './errors'
import type { AppEvent } from './events'
import { METHODS } from './methods'
import type { TranscribeInput } from './schemas'

export interface HttpTransport {
  /** The phone server's origin, e.g. `location.origin`. */
  baseUrl: string
  fetch: typeof globalThis.fetch
  EventSource: typeof globalThis.EventSource
}

/** The phone's client: the same unwrapped API as `apiFromBridge`, over the paired-device cookie. */
export function apiFromHttp({ baseUrl, fetch, EventSource }: HttpTransport): AllemniClient {
  async function post(path: string, contentType: string, body: string | TranscribeInput['audio'] | undefined) {
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': contentType, 'X-Allemni': '1' },
      body,
    })
    if (res.status === 401) throw new ApiError('unauthorized', 'This device is not paired')
    let envelope: Envelope<unknown>
    try {
      envelope = (await res.json()) as Envelope<unknown>
    } catch {
      throw new ApiError('internal', `HTTP ${res.status}`)
    }
    return unwrap(envelope)
  }

  const api: Record<string, (input?: unknown) => Promise<unknown>> = {}
  for (const method of METHODS) {
    api[method] = (input?: unknown) =>
      post(`/api/${method}`, 'application/json', input === undefined ? undefined : JSON.stringify(input))
  }
  api.transcribe = (input) => {
    const { audio, lang } = input as TranscribeInput
    return post(lang ? `/stt?${new URLSearchParams({ lang })}` : '/stt', 'audio/wav', audio)
  }

  return {
    ...(api as unknown as AllemniApi),
    onEvent(listener) {
      const source = new EventSource(`${baseUrl}/events`)
      source.onmessage = (event: { data: string }) => listener(JSON.parse(event.data) as AppEvent)
      return () => source.close()
    },
  }
}
