import { ApiError, type SpeakDTO, type SttError, type AllemniApi, type VoiceSettingsDTO, type VoiceStatusDTO } from '@allemni/contract'
import { speakableText } from '@allemni/core'
import { type Db, getActiveGoal, getFirstUser, type GuruRow, updateUser, type UserRow } from '@allemni/db'
import type { SecretStore } from '../ai/secrets'
import { DEFAULT_TTS_MODEL } from '../audio/elevenlabs'
import { DEFAULT_GOOGLE_VOICE } from '../audio/google'
import { MODEL, scribe, sttOrder } from '../audio/stt'
import { isEnhanced, pickVoice, type SynthesizeResult, type TtsChoice } from '../audio/tts'
import type { ServiceContext } from './context'
import { resolveGuru } from './gurus'
import { requireUser } from './user'

type VoiceApi = Pick<AllemniApi, 'speak' | 'getVoiceStatus' | 'transcribe' | 'downloadSttModel' | 'cancelSttDownload' | 'previewGuruVoice'> &
  VoiceSettingsApi

type VoiceSettingsApi = Pick<
  AllemniApi,
  | 'getVoiceSettings'
  | 'setVoiceSettings'
  | 'saveElevenLabsKey'
  | 'clearElevenLabsKey'
  | 'listElevenLabsVoices'
  | 'previewVoice'
  | 'saveGoogleKey'
  | 'clearGoogleKey'
  | 'listGoogleVoices'
  | 'previewGoogleVoice'
>

const PREVIEW_TEXT = 'Merhaba, nasılsın? Bugün hava çok güzel.'

/** What a Guru's voice says when previewed, by the clip's language; Turkish for any other. */
const PREVIEW_LINES: Record<string, string> = {
  tr: PREVIEW_TEXT,
  en: 'Hello, how are you? The weather is lovely today.',
  ar: 'مرحبًا، كيف حالك؟ الجو جميل جدًا اليوم.',
}

/**
 * The voice every clip is made with: ElevenLabs once the learner chose it and a voice, Google once chosen, else the Mac.
 * Google takes the learner's speed as `speakingRate`.
 */
export function ttsChoice(user: Pick<UserRow, 'ttsProvider' | 'ttsVoiceId' | 'googleVoice' | 'voiceRate'> | null): TtsChoice {
  if (user?.ttsProvider === 'elevenlabs' && user.ttsVoiceId !== null) {
    return { provider: 'elevenlabs', voiceId: user.ttsVoiceId, model: DEFAULT_TTS_MODEL }
  }
  // Google with no voice saved still goes to Google, so a quota or billing failure shows the notice.
  if (user?.ttsProvider === 'google') {
    return { provider: 'google', voiceName: user.googleVoice ?? DEFAULT_GOOGLE_VOICE, rate: user.voiceRate }
  }
  return { provider: 'mac' }
}

type SettingsVoice = Pick<UserRow, 'ttsProvider' | 'ttsVoiceId' | 'googleVoice' | 'voiceRate'>

/**
 * The voice a clip is made with when a Guru teaches: the Guru's own voice when it can be used, else the Settings voice.
 * It can be used when its provider's key is saved and, for Google, when the voice speaks the clip's language.
 * Never silently the Mac voice in place of a Guru voice that cannot be used.
 */
export function guruTtsChoice(a: {
  user: SettingsVoice | null
  guru: Pick<GuruRow, 'voiceProvider' | 'voiceId'> | null
  lang: string
  keys: { eleven: boolean; google: boolean }
}): TtsChoice {
  const provider = a.guru?.voiceProvider ?? null
  const voiceId = a.guru?.voiceId ?? null
  if (provider === 'mac') return { provider: 'mac' }
  if (provider === 'elevenlabs' && voiceId && a.keys.eleven) return { provider: 'elevenlabs', voiceId, model: DEFAULT_TTS_MODEL }
  if (provider === 'google' && voiceId && a.keys.google && voiceId.toLowerCase().startsWith(`${baseLang(a.lang)}-`)) {
    return { provider: 'google', voiceName: voiceId, rate: a.user?.voiceRate ?? 1 }
  }
  return ttsChoice(a.user)
}

const savedKeys = (secrets: SecretStore | null) => ({ eleven: secrets?.read('elevenlabs') != null, google: secrets?.read('google') != null })

/** The voice the next clip is made with: the learner, the active plan's Guru and the saved keys, read fresh each call. */
export async function currentTtsChoice(db: Db, secrets: SecretStore | null, lang: string): Promise<TtsChoice> {
  const user = await getFirstUser(db)
  const goal = user ? await getActiveGoal(db, user.id) : null
  const guru = await resolveGuru({ db }, goal)
  return guruTtsChoice({ user, guru, lang, keys: savedKeys(secrets) })
}

const clipFrom = (ctx: ServiceContext, result: SynthesizeResult): SpeakDTO => {
  if (!('key' in result)) return { url: null, reason: result.error }
  return {
    url: ctx.audioUrl(result.key),
    ...(result.paced ? { paced: true as const } : {}),
    ...(result.fellBack ? { fellBack: result.fellBack, fellBackFrom: result.fellBackFrom } : {}),
  }
}

const keySaved = (ctx: ServiceContext) => ctx.secrets?.read('elevenlabs') != null
const googleKeySet = (ctx: ServiceContext) => ctx.secrets?.read('google') != null

/** Who can transcribe now, the learner's choice first. Empty means speech input is not set up. */
function sttProviders(ctx: ServiceContext, user: Pick<UserRow, 'sttProvider'>) {
  return sttOrder(user.sttProvider, { whisper: ctx.stt.status() === 'ready', elevenlabs: keySaved(ctx) })
}

/** Progress events are throttled to at most 4 per second. */
const PROGRESS_INTERVAL_MS = 250

interface Download {
  controller: AbortController
  progress: { done: number; total: number }
  finished: Promise<void>
}

/** `tr-TR` and `tr_TR` pick the same voices and model language as `tr`. */
const baseLang = (lang: string): string => lang.split(/[-_]/)[0]?.toLowerCase() ?? lang

export function voiceApi(ctx: ServiceContext): VoiceApi {
  let download: Download | null = null

  /** The active plan's language; null for a topic plan. */
  async function targetLang(): Promise<string | null> {
    return (await ctx.graph()).graph.targetLanguage
  }

  async function getVoiceStatus(): Promise<VoiceStatusDTO> {
    const user = await requireUser(ctx)
    const lang = (await targetLang()) ?? ''
    const macVoice = lang === '' ? null : pickVoice(baseLang(lang), await ctx.tts.voices())
    const choice = await currentTtsChoice(ctx.db, ctx.secrets, lang)
    // With ElevenLabs or Google chosen, clips play even when no Mac voice is installed.
    const voice =
      lang === '' ? null : choice.provider === 'google' ? choice.voiceName : (macVoice ?? (choice.provider === 'elevenlabs' ? 'ElevenLabs' : null))
    return {
      tts: { lang, voice, provider: choice.provider },
      stt: ctx.stt.status(),
      sttReady: sttProviders(ctx, user).length > 0,
      download: download && { ...download.progress },
      autoplay: user.voiceAutoplay,
      rate: user.voiceRate,
    }
  }

  function startDownload(): Download {
    const controller = new AbortController()
    const progress = { done: 0, total: MODEL.bytes }
    let lastEmit = -Infinity
    const onProgress = (done: number, total: number) => {
      progress.done = done
      progress.total = total
      const now = ctx.clock().getTime()
      if (now - lastEmit < PROGRESS_INTERVAL_MS) return
      lastEmit = now
      ctx.emit({ type: 'stt.download', done, total, status: 'running' })
    }
    const finished = ctx.stt.downloadModel(onProgress, controller.signal).then(
      (result) => {
        download = null
        // A cancel is the learner's own action; its answer is cancelSttDownload's status, not a failure event.
        if (result === 'aborted') return
        const done = result === 'ok' ? progress.total : progress.done
        ctx.emit({ type: 'stt.download', done, total: progress.total, status: result === 'ok' ? 'ok' : 'failed' })
      },
      (error: unknown) => {
        download = null
        console.warn('[voice] model download failed', error)
        ctx.emit({ type: 'stt.download', done: progress.done, total: progress.total, status: 'failed' })
      },
    )
    return { controller, progress, finished }
  }

  return {
    async speak(i) {
      const text = speakableText(i.text)
      if (text === '') return { url: null, reason: 'nothing_to_say' }
      await requireUser(ctx)
      return clipFrom(ctx, await ctx.tts.synthesize(text, baseLang(i.lang), await currentTtsChoice(ctx.db, ctx.secrets, i.lang)))
    },

    async previewGuruVoice({ voice, lang }) {
      const user = await requireUser(ctx)
      const known = baseLang(lang) in PREVIEW_LINES ? baseLang(lang) : 'tr'
      const guru = voice.provider === 'mac'
        ? { voiceProvider: 'mac' as const, voiceId: null }
        : { voiceProvider: voice.provider, voiceId: voice.provider === 'google' ? voice.voiceName : voice.voiceId }
      const keys = savedKeys(ctx.secrets)
      const choice = guruTtsChoice({ user, guru, lang: known, keys })
      const clip = clipFrom(ctx, await ctx.tts.synthesize(PREVIEW_LINES[known] ?? PREVIEW_TEXT, known, choice))
      // The Settings voice stood in for this one: say why, unless the clip already says it fell back.
      if (clip.url === null || clip.fellBack || voice.provider === 'mac' || choice.provider === voice.provider) return clip
      const keySaved = voice.provider === 'google' ? keys.google : keys.eleven
      return { ...clip, fellBack: keySaved ? 'failed' : 'bad_key', fellBackFrom: voice.provider }
    },

    ...voiceSettingsApi(ctx, targetLang),

    getVoiceStatus,

    async transcribe(i) {
      const lang = i.lang ?? (await targetLang())
      if (lang === null) return { text: null, reason: 'not_ready' }
      const engines = { whisper: (wav: Uint8Array, l: string) => ctx.stt.transcribe(wav, l), elevenlabs: scribe(ctx.eleven) }
      let reason: SttError = 'not_ready'
      // The backup provider gets the same recording when the first one fails.
      for (const provider of sttProviders(ctx, await requireUser(ctx))) {
        const result = await engines[provider](i.audio, baseLang(lang))
        if ('text' in result) return { text: result.text, provider }
        reason = result.error
        if (reason === 'bad_audio') break
      }
      return { text: null, reason }
    },

    async downloadSttModel() {
      download ??= startDownload()
      return getVoiceStatus()
    },

    async cancelSttDownload() {
      if (download) {
        const { controller, finished } = download
        controller.abort()
        await finished
      }
      return getVoiceStatus()
    },
  }
}

/** Provider choice and the ElevenLabs and Google keys. A key goes into `ctx.secrets` and never comes back out. */
function voiceSettingsApi(ctx: ServiceContext, targetLang: () => Promise<string | null>): VoiceSettingsApi {
  async function getVoiceSettings(): Promise<VoiceSettingsDTO> {
    const user = await requireUser(ctx)
    const lang = await targetLang()
    const macVoice = lang === null ? null : pickVoice(baseLang(lang), await ctx.tts.voices())
    const usage = keySaved(ctx) ? await ctx.eleven.usage() : null
    const googleVoices = googleKeySet(ctx) ? await ctx.google.voices() : null
    return {
      tts: user.ttsProvider,
      ttsVoiceId: user.ttsVoiceId,
      stt: user.sttProvider,
      keySaved: keySaved(ctx),
      usage: usage !== null && 'used' in usage ? usage : null,
      keyRejected: usage !== null && 'error' in usage && usage.error === 'bad_key',
      googleKeySet: googleKeySet(ctx),
      googleKeyRejected: googleVoices !== null && 'error' in googleVoices && googleVoices.error === 'bad_key',
      googleVoice: user.googleVoice,
      macVoice,
      macEnhanced: macVoice !== null && isEnhanced(macVoice),
      handsFree: user.handsFree,
      speakReplies: user.speakReplies,
      endSilenceMs: user.endSilenceMs,
    }
  }

  return {
    getVoiceSettings,

    async setVoiceSettings(i) {
      const user = await requireUser(ctx)
      if ((i.tts === 'elevenlabs' || i.stt === 'elevenlabs') && !keySaved(ctx)) {
        throw new ApiError('invalid_input', 'Save an ElevenLabs key first', ['key: required'])
      }
      if (i.tts === 'google' && !googleKeySet(ctx)) {
        throw new ApiError('invalid_input', 'Save a Google Cloud key first', ['key: required'])
      }
      await updateUser(ctx.db, user.id, {
        ttsProvider: i.tts,
        ttsVoiceId: i.ttsVoiceId,
        googleVoice: i.googleVoice,
        sttProvider: i.stt,
        handsFree: i.handsFree,
        speakReplies: i.speakReplies,
        endSilenceMs: i.endSilenceMs,
      })
      return getVoiceSettings()
    },

    async saveElevenLabsKey({ key }) {
      const user = await requireUser(ctx)
      if (!ctx.secrets) throw new ApiError('internal', 'Key storage is unavailable')
      const checked = await ctx.eleven.usage(key)
      if ('error' in checked) {
        if (checked.error === 'offline') throw new ApiError('not_ready', 'offline', ['key: offline'])
        if (checked.error !== 'quota') throw new ApiError('invalid_input', 'bad_key', ['key: bad_key'])
      }
      try {
        ctx.secrets.save('elevenlabs', key)
      } catch (error) {
        throw new ApiError('internal', error instanceof Error ? error.message : 'The key could not be saved')
      }
      const ttsVoiceId = user.ttsVoiceId ?? (await ctx.eleven.voices())[0]?.id ?? null
      await updateUser(ctx.db, user.id, { ttsProvider: 'elevenlabs', ttsVoiceId })
      return getVoiceSettings()
    },

    async clearElevenLabsKey() {
      const user = await requireUser(ctx)
      ctx.secrets?.clear('elevenlabs')
      // Only an ElevenLabs choice goes back to the Mac voice; a Google choice stays.
      await updateUser(ctx.db, user.id, {
        ttsProvider: user.ttsProvider === 'elevenlabs' ? 'mac' : undefined,
        ttsVoiceId: null,
        sttProvider: 'whisper',
      })
      return getVoiceSettings()
    },

    listElevenLabsVoices: () => ctx.eleven.voices(),

    async previewVoice({ voiceId }) {
      const lang = baseLang((await targetLang()) ?? 'tr')
      return clipFrom(ctx, await ctx.tts.synthesize(PREVIEW_TEXT, lang, { provider: 'elevenlabs', voiceId, model: DEFAULT_TTS_MODEL }))
    },

    async saveGoogleKey({ key }) {
      const user = await requireUser(ctx)
      if (!ctx.secrets) throw new ApiError('internal', 'Key storage is unavailable')
      // Listing voices checks the key without spending characters; nothing is saved unless Google accepts it.
      const checked = await ctx.google.voices(key)
      if ('error' in checked) {
        if (checked.error === 'offline') throw new ApiError('not_ready', 'offline', ['key: offline'])
        if (checked.error === 'api_disabled') throw new ApiError('invalid_input', 'api_disabled', ['key: api_disabled'])
        if (checked.error !== 'quota') throw new ApiError('invalid_input', 'bad_key', ['key: bad_key'])
      }
      try {
        ctx.secrets.save('google', key)
      } catch (error) {
        throw new ApiError('internal', error instanceof Error ? error.message : 'The key could not be saved')
      }
      // With no voice list (quota or billing off), keep a default voice so clips still try Google and show the notice.
      const googleVoice = user.googleVoice ?? (Array.isArray(checked) ? checked[0]?.id : undefined) ?? DEFAULT_GOOGLE_VOICE
      await updateUser(ctx.db, user.id, { ttsProvider: 'google', googleVoice })
      return getVoiceSettings()
    },

    async clearGoogleKey() {
      const user = await requireUser(ctx)
      ctx.secrets?.clear('google')
      // Only a Google choice goes back to the Mac voice; ElevenLabs and speech input stay as they are.
      await updateUser(ctx.db, user.id, { ttsProvider: user.ttsProvider === 'google' ? 'mac' : undefined, googleVoice: null })
      return getVoiceSettings()
    },

    async listGoogleVoices() {
      const voices = await ctx.google.voices()
      return Array.isArray(voices) ? voices : []
    },

    async previewGoogleVoice({ voiceName }) {
      const user = await requireUser(ctx)
      const lang = baseLang((await targetLang()) ?? 'tr')
      return clipFrom(ctx, await ctx.tts.synthesize(PREVIEW_TEXT, lang, { provider: 'google', voiceName, rate: user.voiceRate }))
    },
  }
}

/** Synthesizes clips ahead of the learner reaching them. Best-effort: failures are logged, never thrown. */
export interface AudioPrefetch {
  add(texts: string[], lang: string): void
  /** Drops what is queued and resolves once the clip in progress is done. */
  stop(): Promise<void>
}

export function createAudioPrefetch(tts: Pick<ServiceContext['tts'], 'synthesize'>): AudioPrefetch {
  const queued = new Set<string>()
  let tail: Promise<void> = Promise.resolve()
  let stopped = false

  async function run(text: string, lang: string): Promise<void> {
    if (stopped) return
    try {
      const result = await tts.synthesize(text, lang)
      if ('error' in result && result.error === 'failed') console.warn('[voice] prefetch could not synthesize a clip')
    } catch (error) {
      console.warn('[voice] prefetch failed', error)
    }
  }

  return {
    add(texts, lang) {
      for (const text of texts.map(speakableText)) {
        const id = `${lang}\n${text}`
        if (stopped || text === '' || queued.has(id)) continue
        queued.add(id)
        // One chain keeps it to one `say` at a time.
        tail = tail.then(() => {
          queued.delete(id)
          return run(text, baseLang(lang))
        })
      }
    },
    stop() {
      stopped = true
      return tail
    },
  }
}
