import type { GoogleVoiceDTO, VoiceRate } from '@allemni/contract'
import { z } from 'zod'
import { guardHost } from './elevenlabs'

export const GOOGLE_TTS_HOST = 'texttospeech.googleapis.com'
const LANGUAGE = 'tr-TR'

/**
 * The voice used when Google is chosen but no voice is saved yet (the voice list failed when the key was saved,
 * e.g. billing off). Google is still asked, so a failure falls back to the Mac voice with the notice.
 */
export const DEFAULT_GOOGLE_VOICE = 'tr-TR-Wavenet-A'
const TIMEOUT_MS = 20_000

export type GoogleError = { error: 'no_key' | 'bad_key' | 'api_disabled' | 'quota' | 'offline' | 'failed' }

export interface GoogleTts {
  /** `paced`: the speaking rate is in the audio, so the player plays it at 1×. */
  tts(text: string, voiceName: string, rate: VoiceRate): Promise<{ mp3: Uint8Array; paced: boolean } | GoogleError>
  /** With `key`, checks that key instead of the stored one. Without, remembered per stored key for the app session. */
  voices(key?: string): Promise<GoogleVoiceDTO[] | GoogleError>
}

/** Without a key store (tests, the phone-only paths) every call is `no_key` and nothing is fetched. */
export const NO_GOOGLE_TTS: GoogleTts = {
  tts: async () => ({ error: 'no_key' }),
  voices: async () => ({ error: 'no_key' }),
}

/**
 * Voice families that refuse `audioConfig.speakingRate`. Verified 2026-11-14 against
 * docs.cloud.google.com/text-to-speech/docs/chirp3-hd and the AudioConfig reference: none do; every
 * family, Chirp 3: HD included, takes 0.25–2.0. A family listed here is made at 1 and cached unpaced,
 * and the player slows it as it does the Mac voice.
 */
const NO_SPEAKING_RATE: readonly RegExp[] = []

export const takesSpeakingRate = (voiceName: string): boolean => !NO_SPEAKING_RATE.some((family) => family.test(voiceName))

const ErrorBody = z.object({
  error: z.object({
    code: z.number().optional(),
    status: z.string().optional(),
    details: z.array(z.object({ reason: z.string().optional() }).loose()).optional(),
    errors: z.array(z.object({ reason: z.string().optional() }).loose()).optional(),
  }),
})
const Synthesized = z.object({ audioContent: z.string().min(1) })
const Voices = z.object({
  voices: z
    .array(z.object({ languageCodes: z.array(z.string()), name: z.string(), ssmlGender: z.string().optional() }))
    .optional()
    .default([]),
})

/** What went wrong, by the ErrorInfo reason first, then the status. Never the body text, which can name the key. */
export async function googleErrorFor(res: Response): Promise<GoogleError> {
  const body = ErrorBody.safeParse(await res.json().catch(() => null))
  const reasons = body.success ? [...(body.data.error.details ?? []), ...(body.data.error.errors ?? [])].map((d) => d.reason ?? '') : []
  if (reasons.some((r) => r.startsWith('API_KEY_'))) return { error: 'bad_key' }
  if (reasons.some((r) => r === 'SERVICE_DISABLED' || r === 'accessNotConfigured')) return { error: 'api_disabled' }
  if (reasons.some((r) => r === 'BILLING_DISABLED' || r === 'RATE_LIMIT_EXCEEDED' || r === 'RESOURCE_EXHAUSTED')) return { error: 'quota' }
  if (res.status === 429) return { error: 'quota' }
  if (res.status === 401 || res.status === 403) return { error: 'bad_key' }
  return { error: 'failed' }
}

const TIERS: [RegExp, GoogleVoiceDTO['tier']][] = [
  [/^Chirp3-HD-(.+)$/, 'chirp3-hd'],
  [/^Neural2-(.+)$/, 'neural2'],
  [/^Wavenet-(.+)$/, 'wavenet'],
  [/^Standard-(.+)$/, 'standard'],
]
const TIER_ORDER: GoogleVoiceDTO['tier'][] = ['chirp3-hd', 'neural2', 'wavenet', 'standard', 'other']

function toVoice(name: string, ssmlGender: string | undefined): GoogleVoiceDTO {
  const rest = name.replace(/^[a-z]{2,3}-[A-Z]{2}-/, '')
  const gender = ssmlGender === 'FEMALE' ? 'female' : ssmlGender === 'MALE' ? 'male' : null
  for (const [pattern, tier] of TIERS) {
    const variant = pattern.exec(rest)?.[1]
    if (variant !== undefined) return { id: name, tier, variant, gender }
  }
  return { id: name, tier: 'other', variant: rest, gender }
}

const byTierThenName = (a: GoogleVoiceDTO, b: GoogleVoiceDTO) =>
  TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier) || a.id.localeCompare(b.id)

export function createGoogleTts(a: { key: () => string | null; fetch: typeof globalThis.fetch }): GoogleTts {
  const send = guardHost(a.fetch, GOOGLE_TTS_HOST)
  let listed: { key: string; voices: GoogleVoiceDTO[] } | null = null

  /** The response when it is 2xx; otherwise what went wrong. The key goes in a header only, never the url. */
  async function call(path: string, init: RequestInit, key: string | null): Promise<Response | GoogleError> {
    if (key === null) return { error: 'no_key' }
    let res: Response
    try {
      res = await send(`https://${GOOGLE_TTS_HOST}${path}`, {
        ...init,
        headers: { ...init.headers, 'x-goog-api-key': key },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      return { error: 'offline' }
    }
    return res.ok ? res : googleErrorFor(res)
  }

  async function list(key: string | null): Promise<GoogleVoiceDTO[] | GoogleError> {
    const res = await call(`/v1/voices?languageCode=${LANGUAGE}`, {}, key)
    if (!(res instanceof Response)) return res
    const body = Voices.safeParse(await res.json().catch(() => null))
    if (!body.success) return { error: 'failed' }
    return body.data.voices
      .filter((v) => v.languageCodes.includes(LANGUAGE))
      .map((v) => toVoice(v.name, v.ssmlGender))
      .sort(byTierThenName)
  }

  return {
    async tts(text, voiceName, rate) {
      const paced = takesSpeakingRate(voiceName)
      const body = {
        input: { text },
        voice: { languageCode: LANGUAGE, name: voiceName },
        audioConfig: { audioEncoding: 'MP3', ...(paced ? { speakingRate: rate } : {}) },
      }
      const res = await call('/v1/text:synthesize', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }, a.key())
      if (!(res instanceof Response)) return res
      const parsed = Synthesized.safeParse(await res.json().catch(() => null))
      if (!parsed.success) return { error: 'failed' }
      return { mp3: new Uint8Array(Buffer.from(parsed.data.audioContent, 'base64')), paced }
    },

    async voices(key) {
      if (key !== undefined) return list(key)
      const stored = a.key()
      if (stored !== null && listed?.key === stored) return listed.voices
      const voices = await list(stored)
      if (stored !== null && Array.isArray(voices)) listed = { key: stored, voices }
      return voices
    },
  }
}
