import { createHash, randomUUID } from 'node:crypto'
import { access, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { VoiceFallback, VoiceRate } from '@allemni/contract'
import type { Runner } from '../proc'
import { type ElevenError, type ElevenLabs, NO_ELEVENLABS } from './elevenlabs'
import { type GoogleError, type GoogleTts, NO_GOOGLE_TTS, takesSpeakingRate } from './google'

export type Voice = { name: string; lang: string }
/**
 * `paced`: the speech speed is already in the audio (Google), so it plays at 1×.
 * `fellBack`: the learner chose ElevenLabs or Google (`fellBackFrom`), but this clip is the Mac voice, and why.
 */
export type SynthesizeResult =
  | { key: string; paced?: true; fellBack?: VoiceFallback; fellBackFrom?: 'elevenlabs' | 'google' }
  | { error: 'voice_missing' | 'failed' }
export type TtsChoice =
  | { provider: 'mac' }
  | { provider: 'elevenlabs'; voiceId: string; model: string }
  | { provider: 'google'; voiceName: string; rate: VoiceRate }

const MAC: TtsChoice = { provider: 'mac' }
const FALLBACK: Record<ElevenError['error'], VoiceFallback> = {
  no_key: 'bad_key',
  bad_key: 'bad_key',
  quota: 'quota',
  offline: 'offline',
  failed: 'failed',
}
export const GOOGLE_FALLBACK: Record<GoogleError['error'], VoiceFallback> = {
  no_key: 'bad_key',
  bad_key: 'bad_key',
  api_disabled: 'bad_key',
  quota: 'quota',
  offline: 'offline',
  failed: 'failed',
}

const SAY = '/usr/bin/say'
const AFCONVERT = '/usr/bin/afconvert'
const SAY_TIMEOUT_MS = 20_000
const AFCONVERT_TIMEOUT_MS = 10_000

const PREFERRED_VOICE: Record<string, string> = { tr: 'Yelda' }

/** One `say -v '?'` line: name (may hold spaces and parentheses), locale, `# sample`. */
const VOICE_LINE = /^(.+?)\s+([a-z]{2,3}_[A-Za-z0-9]+)\s+#/

export function parseVoices(sayList: string): Voice[] {
  return sayList.split('\n').flatMap((line) => {
    const [, name, lang] = VOICE_LINE.exec(line) ?? []
    return name && lang ? [{ name, lang }] : []
  })
}

export const isEnhanced = (voice: string) => /\((Enhanced|Premium)\)/.test(voice)

export function pickVoice(lang: string, voices: Voice[]): string | null {
  const forLang = voices.filter((v) => v.lang.startsWith(`${lang}_`))
  const preferred = PREFERRED_VOICE[lang]
  if (preferred !== undefined) {
    const named = [`${preferred} (Premium)`, `${preferred} (Enhanced)`, preferred].find((name) => forLang.some((v) => v.name === name))
    if (named !== undefined) return named
  }
  const best = forLang.find((v) => isEnhanced(v.name)) ?? forLang[0]
  return best?.name ?? null
}

const normalize = (text: string) => text.normalize('NFC').trim()

export function audioKey(voice: string, text: string): string {
  return createHash('sha256').update(`${voice}\n${normalize(text)}`).digest('hex')
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  )

export function createTts({
  runner,
  dir,
  tmpDir,
  eleven = NO_ELEVENLABS,
  google = NO_GOOGLE_TTS,
}: {
  runner: Runner
  dir: string
  tmpDir: string
  eleven?: ElevenLabs
  google?: GoogleTts
}) {
  let voiceList: Promise<Voice[]> | null = null
  const inFlight = new Map<string, Promise<unknown>>()

  function voices(): Promise<Voice[]> {
    voiceList ??= runner(SAY, ['-v', '?'], { timeoutMs: SAY_TIMEOUT_MS }).then((r) => {
      if (r.code === 0) return parseVoices(r.stdout)
      voiceList = null
      return []
    })
    return voiceList
  }

  /** Concurrent requests for one clip share one run. */
  function once<T>(key: string, run: () => Promise<T>): Promise<T> {
    let pending = inFlight.get(key) as Promise<T> | undefined
    if (pending === undefined) {
      pending = run().finally(() => inFlight.delete(key))
      inFlight.set(key, pending)
    }
    return pending
  }

  /** Makes `<key>.m4a` in the cache: `source` writes an input file under `base`, afconvert turns it into AAC. */
  async function render(key: string, source: (base: string) => Promise<string | null>): Promise<boolean> {
    const out = join(dir, `${key}.m4a`)
    if (await exists(out)) return true

    await mkdir(dir, { recursive: true })
    await mkdir(tmpDir, { recursive: true })
    const base = join(tmpDir, `${key}-${randomUUID()}`)
    const part = `${out}.part`
    try {
      const input = await source(base)
      if (input === null) return false
      const converted = await runner(AFCONVERT, ['-f', 'm4af', '-d', 'aac', input, part], { timeoutMs: AFCONVERT_TIMEOUT_MS })
      if (converted.code !== 0) return false
      await rename(part, out)
      return true
    } catch {
      return false
    } finally {
      await Promise.all([`${base}.txt`, `${base}.aiff`, `${base}.mp3`, part].map((p) => rm(p, { force: true })))
    }
  }

  async function withMac(text: string, lang: string): Promise<SynthesizeResult> {
    const voice = pickVoice(lang, await voices())
    if (voice === null) return { error: 'voice_missing' }
    const key = audioKey(voice, text)
    return once(key, async () => {
      const ok = await render(key, async (base) => {
        await writeFile(`${base}.txt`, normalize(text), 'utf8')
        const said = await runner(SAY, ['-v', voice, '-f', `${base}.txt`, '-o', `${base}.aiff`], { timeoutMs: SAY_TIMEOUT_MS })
        return said.code === 0 ? `${base}.aiff` : null
      })
      return ok ? { key } : { error: 'failed' as const }
    })
  }

  async function withElevenLabs(text: string, choice: Extract<TtsChoice, { provider: 'elevenlabs' }>): Promise<{ key: string } | ElevenError> {
    const key = audioKey(`elevenlabs:${choice.voiceId}:${choice.model}`, text)
    return once(key, async () => {
      let failure: ElevenError = { error: 'failed' }
      const ok = await render(key, async (base) => {
        const mp3 = await eleven.tts(normalize(text), choice.voiceId, choice.model)
        if (!(mp3 instanceof Uint8Array)) {
          failure = mp3
          return null
        }
        await writeFile(`${base}.mp3`, mp3)
        return `${base}.mp3`
      })
      return ok ? { key } : failure
    })
  }

  /**
   * A voice family that takes `speakingRate` is cached per rate and comes back paced; one that does not is
   * made at 1 and cached once, unpaced, so a cache hit always says the same as a fresh render.
   */
  async function withGoogle(text: string, choice: Extract<TtsChoice, { provider: 'google' }>): Promise<{ key: string; paced?: true } | GoogleError> {
    const paced = takesSpeakingRate(choice.voiceName)
    const rate: VoiceRate = paced ? choice.rate : 1
    const key = audioKey(`google:${choice.voiceName}:${rate}`, text)
    return once(key, async () => {
      let failure: GoogleError = { error: 'failed' }
      const ok = await render(key, async (base) => {
        const made = await google.tts(normalize(text), choice.voiceName, rate)
        if ('error' in made) {
          failure = made
          return null
        }
        await writeFile(`${base}.mp3`, made.mp3)
        return `${base}.mp3`
      })
      if (!ok) return failure
      return paced ? { key, paced: true as const } : { key }
    })
  }

  /** The Mac clip is unpaced: the player slows it as it always has. */
  async function fallBack(text: string, lang: string, fellBack: VoiceFallback, from: 'elevenlabs' | 'google'): Promise<SynthesizeResult> {
    const mac = await withMac(text, lang)
    return 'key' in mac ? { ...mac, fellBack, fellBackFrom: from } : mac
  }

  async function synthesize(text: string, lang: string, choice: TtsChoice = MAC): Promise<SynthesizeResult> {
    if (choice.provider === 'mac') return withMac(text, lang)
    if (choice.provider === 'google') {
      const made = await withGoogle(text, choice)
      return 'key' in made ? made : fallBack(text, lang, GOOGLE_FALLBACK[made.error], 'google')
    }
    const made = await withElevenLabs(text, choice)
    return 'key' in made ? made : fallBack(text, lang, FALLBACK[made.error], 'elevenlabs')
  }

  return { voices, synthesize }
}
