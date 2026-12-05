import type { VoiceOptionDTO } from '@allemni/contract'
import { z } from 'zod'

export const ELEVENLABS_HOST = 'api.elevenlabs.io'
export const DEFAULT_TTS_MODEL = 'eleven_multilingual_v2'
// The docs (verified 2026-11-13) list scribe_v2; scribe_v1 is no longer documented.
const STT_MODEL = 'scribe_v2'
const TIMEOUT_MS = 20_000
// multilingual_v2 rejects language_code; the v2.5 models take it.
const TAKES_LANGUAGE = /_v2_5$/

export type ElevenError = { error: 'no_key' | 'bad_key' | 'quota' | 'offline' | 'failed' }
export type Usage = { used: number; limit: number }

export interface ElevenLabs {
  tts(text: string, voiceId: string, model: string): Promise<Uint8Array | ElevenError>
  stt(wav: Uint8Array, lang: string): Promise<string | ElevenError>
  /** Turkish library voices, then the learner's own; empty when ElevenLabs cannot be reached. */
  voices(): Promise<VoiceOptionDTO[]>
  /** With `key`, checks that key instead of the stored one. */
  usage(key?: string): Promise<Usage | ElevenError>
}

/** Without a key store (tests, the phone-only paths) every call is `no_key` and nothing is fetched. */
export const NO_ELEVENLABS: ElevenLabs = {
  tts: async () => ({ error: 'no_key' }),
  stt: async () => ({ error: 'no_key' }),
  voices: async () => [],
  usage: async () => ({ error: 'no_key' }),
}

/**
 * Only https://`host` (api.elevenlabs.io unless named), and redirects are errors: fetch keeps custom
 * headers across a cross-origin redirect, so following one could hand the key to another host.
 */
export function guardHost(fetch: typeof globalThis.fetch, host = ELEVENLABS_HOST) {
  return (url: string, init: RequestInit): Promise<Response> => {
    const target = new URL(url)
    if (target.protocol !== 'https:' || target.host !== host) {
      return Promise.reject(new Error(`Host ${target.host} is not allowed`))
    }
    return fetch(target, { ...init, redirect: 'error' })
  }
}

const ErrorBody = z.object({ detail: z.object({ status: z.string() }) })
const Subscription = z.object({ character_count: z.number(), character_limit: z.number() })
const SharedVoices = z.object({ voices: z.array(z.object({ voice_id: z.string(), name: z.string(), accent: z.string().nullish() })) })
const OwnVoices = z.object({
  voices: z.array(z.object({ voice_id: z.string(), name: z.string(), labels: z.record(z.string(), z.string()).nullish() })),
})
const Transcript = z.object({ text: z.string() })

async function errorFor(res: Response): Promise<ElevenError> {
  const body = ErrorBody.safeParse(await res.json().catch(() => null))
  if (body.success && body.data.detail.status === 'quota_exceeded') return { error: 'quota' }
  if (res.status === 401) return { error: 'bad_key' }
  return { error: 'failed' }
}

export function createElevenLabs(a: { key: () => string | null; fetch: typeof globalThis.fetch }): ElevenLabs {
  const send = guardHost(a.fetch)

  /** The response when it is 2xx; otherwise what went wrong, never the key or the body text. */
  async function call(path: string, init: RequestInit = {}, key = a.key()): Promise<Response | ElevenError> {
    if (key === null) return { error: 'no_key' }
    let res: Response
    try {
      res = await send(`https://${ELEVENLABS_HOST}${path}`, {
        ...init,
        headers: { ...init.headers, 'xi-api-key': key },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      return { error: 'offline' }
    }
    return res.ok ? res : errorFor(res)
  }

  async function parsed<T>(path: string, schema: z.ZodType<T>, key?: string): Promise<T | ElevenError> {
    const res = await call(path, {}, key)
    if (!(res instanceof Response)) return res
    const body = schema.safeParse(await res.json().catch(() => null))
    return body.success ? body.data : { error: 'failed' }
  }

  return {
    async tts(text, voiceId, model) {
      const body = { text, model_id: model, ...(TAKES_LANGUAGE.test(model) ? { language_code: 'tr' } : {}) }
      const res = await call(`/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!(res instanceof Response)) return res
      try {
        return new Uint8Array(await res.arrayBuffer())
      } catch {
        return { error: 'offline' }
      }
    },

    async stt(wav, lang) {
      const form = new FormData()
      form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'speech.wav')
      form.append('model_id', STT_MODEL)
      form.append('language_code', lang)
      const res = await call('/v1/speech-to-text', { method: 'POST', body: form })
      if (!(res instanceof Response)) return res
      const body = Transcript.safeParse(await res.json().catch(() => null))
      return body.success ? body.data.text.trim() : { error: 'failed' }
    },

    async voices() {
      const [shared, own] = await Promise.all([
        parsed('/v1/shared-voices?language=tr&page_size=30', SharedVoices),
        parsed('/v1/voices', OwnVoices),
      ])
      const options: VoiceOptionDTO[] = [
        ...('voices' in shared ? shared.voices.map((v) => ({ id: v.voice_id, name: v.name, accent: v.accent ?? null, previewUrl: null })) : []),
        ...('voices' in own ? own.voices.map((v) => ({ id: v.voice_id, name: v.name, accent: v.labels?.['accent'] ?? null, previewUrl: null })) : []),
      ]
      return options.filter((v, i) => options.findIndex((o) => o.id === v.id) === i)
    },

    async usage(key) {
      const sub = await parsed('/v1/user/subscription', Subscription, key)
      return 'error' in sub ? sub : { used: sub.character_count, limit: sub.character_limit }
    },
  }
}
