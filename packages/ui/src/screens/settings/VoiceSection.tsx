import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ApiError,
  type AppEvent,
  type SettingsInput,
  type SttProvider,
  type AllemniApi,
  type AllemniEvents,
  type EndSilenceMs,
  type GoogleVoiceDTO,
  type SpeakDTO,
  type TtsProvider,
  type VoiceOptionDTO,
  type VoiceRate,
  type VoiceSettingsDTO,
  type VoiceStatusDTO,
} from '@allemni/contract'
import { useEffect, useEffectEvent, useId, useState, type FormEvent, type ReactNode } from 'react'
import { useFormatter, useLocale, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useSurface } from '../../app/useAppState'
import { SPEAK_KEY, VOICE_SETTINGS_KEY, VOICE_STATUS_KEY } from '../../audio/useAudio'
import { voiceFallbackKey } from '../../audio/VoiceNotice'
import { Button, Dialog, Field, ProgressBar, SegmentedControl, Stack, SWITCH_INPUT } from '../../primitives'
import { SaveStatus, useSaveUser, type SaveState } from './Settings'

const BREW_COMMAND = 'brew install whisper-cpp'
// ggml-small-q5_1.bin, pinned in the desktop STT engine.
const MODEL_MB = 190
// A short line per target language to hear the chosen voice and speed.
const SAMPLES: Record<string, string> = { tr: 'Merhaba, nasılsın?' }
const RATES = { normal: 1, slower: 0.75 } as const satisfies Record<string, VoiceRate>
type RateName = keyof typeof RATES

export const ELEVENLABS_VOICES_KEY = ['elevenLabsVoices'] as const
const API_KEYS_URL = 'https://elevenlabs.io/app/settings/api-keys'
export const GOOGLE_VOICES_KEY = ['googleVoices'] as const
const GOOGLE_KEYS_URL = 'https://console.cloud.google.com/apis/credentials'
const GOOGLE_QUOTAS_URL = 'https://console.cloud.google.com/apis/api/texttospeech.googleapis.com/quotas'
// Google's own product names for its voice families; not translated.
const GOOGLE_TIERS: Record<GoogleVoiceDTO['tier'], string> = {
  'chirp3-hd': 'Chirp3-HD',
  neural2: 'Neural2',
  wavenet: 'Wavenet',
  standard: 'Standard',
  other: '',
}
const LINK = 'font-medium text-accent hover:underline'
const inputClass =
  'min-h-11 w-full rounded-md border border-input desk:min-h-9 bg-card px-3 text-base text-fg aria-invalid:border-warn'

const progressClass =
  'block h-2 w-full appearance-none overflow-hidden rounded-sm bg-sunken [&::-moz-progress-bar]:bg-accent [&::-webkit-progress-bar]:bg-sunken [&::-webkit-progress-value]:bg-accent'

export function VoiceSection() {
  const api = useApi()
  const status = useQuery({ queryKey: VOICE_STATUS_KEY, queryFn: () => api.getVoiceStatus() })
  if (!status.data) return <div aria-busy="true" className="min-h-24" />
  return <VoiceSettings status={status.data} />
}

function VoiceSettings({ status }: { status: VoiceStatusDTO }) {
  const t = useTranslations('settings.voice')
  const locale = useLocale()
  const onMac = useSurface() === 'desktop'
  const { lang, voice, provider } = status.tts
  const language = lang ? (new Intl.DisplayNames([locale], { type: 'language' }).of(lang) ?? lang) : ''
  const sample = SAMPLES[lang.split(/[-_]/)[0] ?? '']

  return (
    <Stack gap="md">
      {onMac ? (
        <ProviderSection language={language} />
      ) : (
        <Stack gap="sm">
          <p className="text-sm font-medium">{t('voiceLabel')}</p>
          {voice && provider !== 'mac' ? (
            <>
              {/* The phone plays the Mac's choice; the key and the voice list stay on the Mac. */}
              <p className="font-medium">{t(`remote.${provider}`)}</p>
              <p className="text-sm text-muted">{t('onMac')}</p>
            </>
          ) : voice ? (
            <p className="font-medium">
              <bdi>{voice}</bdi>
            </p>
          ) : (
            <>
              <p className="text-pretty">{t('missing', { language })}</p>
              <p className="text-sm text-muted">{t('onMac')}</p>
            </>
          )}
        </Stack>
      )}
      {voice && <PlaybackSettings status={status} sample={sample} />}
      <SpeechInput status={status} onMac={onMac} />
    </Stack>
  )
}

// Which voice makes the clips. The key and provider stay on the Mac, so this block is desktop-only.
function ProviderSection({ language }: { language: string }) {
  const api = useApi()
  const settings = useQuery({ queryKey: VOICE_SETTINGS_KEY, queryFn: () => api.getVoiceSettings() })
  if (!settings.data) return <div aria-busy="true" className="min-h-24" />
  return <Providers settings={settings.data} language={language} />
}

// Every provider or voice change also changes what the play buttons use: the voice status refetches and the
// clip urls kept for the old voice are dropped.
function useApplySettings() {
  const queryClient = useQueryClient()
  return async (call: () => Promise<VoiceSettingsDTO>) => {
    const next = await call()
    queryClient.setQueryData(VOICE_SETTINGS_KEY, next)
    queryClient.removeQueries({ queryKey: SPEAK_KEY })
    void queryClient.invalidateQueries({ queryKey: VOICE_STATUS_KEY })
    return next
  }
}

// A provider can be chosen once it can make clips: the Mac always, ElevenLabs and Google with a saved key.
function usable(provider: TtsProvider, settings: VoiceSettingsDTO): boolean {
  if (provider === 'elevenlabs') return settings.keySaved
  if (provider === 'google') return settings.googleKeySet
  return true
}

function Providers({ settings, language }: { settings: VoiceSettingsDTO; language: string }) {
  const t = useTranslations('settings.voice')
  const api = useApi()
  const apply = useApplySettings()
  // The ElevenLabs and Google tabs can be open before a key exists; the provider switches once one is saved.
  const [tab, setTab] = useState<TtsProvider>(settings.tts)
  const [state, setState] = useState<SaveState>('idle')

  async function choose(next: TtsProvider) {
    setTab(next)
    if (next === settings.tts || !usable(next, settings)) return
    setState('saving')
    try {
      await apply(() => api.setVoiceSettings({ tts: next }))
      setState('saved')
    } catch {
      setState('failed')
    }
  }

  return (
    <Stack gap="md">
      <div className="flex flex-col items-start gap-1">
        <p aria-hidden="true" className="text-sm font-medium">
          {t('voiceLabel')}
        </p>
        <SegmentedControl<TtsProvider>
          label={t('provider.label')}
          value={tab}
          options={[
            { value: 'mac', label: t('provider.mac') },
            { value: 'elevenlabs', label: t('provider.elevenlabs') },
            { value: 'google', label: t('provider.google') },
          ]}
          onChange={(next) => void choose(next)}
        />
      </div>
      {tab === 'mac' && <MacVoice settings={settings} language={language} />}
      {tab === 'elevenlabs' && <ElevenLabsVoice settings={settings} />}
      {tab === 'google' && <GoogleVoice settings={settings} />}
      <SaveStatus state={state} />
    </Stack>
  )
}

function MacVoice({ settings, language }: { settings: VoiceSettingsDTO; language: string }) {
  const t = useTranslations('settings.voice')
  if (!settings.macVoice) {
    return (
      <Stack gap="sm">
        <p className="text-pretty">{t('missing', { language })}</p>
        <InstallVoiceSteps language={language} />
      </Stack>
    )
  }
  return (
    <Stack gap="sm">
      {/* bdi, not dir="auto": a Latin name keeps the page's start edge in Arabic. */}
      <p className="font-medium">
        <bdi>{settings.macVoice}</bdi>
      </p>
      {!settings.macEnhanced && <p className="text-sm text-muted text-pretty">{t('macEnhancedHint')}</p>}
    </Stack>
  )
}

function InstallVoiceSteps({ language }: { language: string }) {
  const t = useTranslations('settings.voice')
  return (
    <ol aria-label={t('installSteps')} className="flex list-decimal flex-col gap-1 ps-5 text-sm text-muted text-pretty">
      <li>{t('step1')}</li>
      <li>{t('step2')}</li>
      <li>{t('step3', { language })}</li>
    </ol>
  )
}

function ElevenLabsVoice({ settings }: { settings: VoiceSettingsDTO }) {
  const t = useTranslations('settings.voice.eleven')
  const [removing, setRemoving] = useState(false)

  return (
    <Stack gap="md">
      <p className="text-sm text-muted text-pretty">{t('intro')}</p>
      {settings.keySaved ? (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="font-medium">{t('saved')}</p>
            <Button variant="ghost" onClick={() => setRemoving(true)}>
              {t('remove')}
            </Button>
          </div>
          {settings.keyRejected ? (
            <p role="alert" className="text-sm font-medium text-warn text-pretty">
              {t('keyRejected')}
            </p>
          ) : (
            <UsageMeter usage={settings.usage} />
          )}
          <VoicePicker selected={settings.ttsVoiceId} />
        </>
      ) : (
        <KeyForm
          ns="settings.voice.eleven"
          inputName="elevenlabs-api-key"
          href={API_KEYS_URL}
          save={(api, key) => api.saveElevenLabsKey({ key })}
        />
      )}
      {removing && (
        <RemoveKeyDialog ns="settings.voice.eleven" remove={(api) => api.clearElevenLabsKey()} onClose={() => setRemoving(false)} />
      )}
    </Stack>
  )
}

type KeyNs = 'settings.voice.eleven' | 'settings.voice.google'
type KeyProblem = 'bad_key' | 'api_disabled' | 'offline' | 'saveFailed'
const KEY_PROBLEMS: readonly string[] = ['bad_key', 'api_disabled', 'offline'] satisfies KeyProblem[]

function problemOf(error: unknown): KeyProblem {
  if (error instanceof ApiError && KEY_PROBLEMS.includes(error.message)) return error.message as KeyProblem
  return 'saveFailed'
}

function KeyForm(p: { ns: KeyNs; inputName: string; href: string; save(api: AllemniApi, key: string): Promise<VoiceSettingsDTO> }) {
  const t = useTranslations(p.ns)
  const api = useApi()
  const apply = useApplySettings()
  const [draft, setDraft] = useState('')
  const [problem, setProblem] = useState<KeyProblem | null>(null)
  const [pending, setPending] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const key = draft.trim()
    if (key === '') return setProblem('bad_key')
    setProblem(null)
    setPending(true)
    try {
      await apply(() => p.save(api, key))
    } catch (error) {
      setProblem(problemOf(error))
      setPending(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
      <Field
        label={t('keyLabel')}
        description={
          <>
            {t('keyHint')}{' '}
            <a href={p.href} target="_blank" rel="noreferrer" className={LINK}>
              {t('getKey')}
            </a>
          </>
        }
        error={problem ? t(problem) : undefined}
      >
        {(control) => (
          <input
            {...control}
            aria-invalid={problem === 'bad_key' ? true : undefined}
            type="password"
            name={p.inputName}
            autoComplete="off"
            spellCheck={false}
            dir="ltr"
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
            className={inputClass}
          />
        )}
      </Field>
      <Button type="submit" variant="primary" pending={pending} className="self-start">
        {t('save')}
      </Button>
    </form>
  )
}

function UsageMeter({ usage }: { usage: VoiceSettingsDTO['usage'] }) {
  const t = useTranslations('settings.voice.eleven')
  const format = useFormatter()
  if (!usage) return <p className="text-sm text-muted">{t('usageUnknown')}</p>
  const text = t('usage', { used: format.number(usage.used), limit: format.number(usage.limit) })
  return (
    <Stack gap="sm">
      <p className="text-sm text-muted tabular-nums">{text}</p>
      <ProgressBar value={usage.limit > 0 ? usage.used / usage.limit : 1} label={text} tone="accent" className="max-w-80" />
    </Stack>
  )
}

function VoicePicker({ selected }: { selected: string | null }) {
  const t = useTranslations('settings.voice.eleven')
  const api = useApi()
  const queryClient = useQueryClient()
  const apply = useApplySettings()
  const voices = useQuery({ queryKey: ELEVENLABS_VOICES_KEY, queryFn: () => api.listElevenLabsVoices() })
  const legendId = useId()
  const [failed, setFailed] = useState(false)

  async function pick(id: string) {
    const before = queryClient.getQueryData<VoiceSettingsDTO>(VOICE_SETTINGS_KEY)
    queryClient.setQueryData<VoiceSettingsDTO>(VOICE_SETTINGS_KEY, (s) => s && { ...s, ttsVoiceId: id })
    setFailed(false)
    try {
      await apply(() => api.setVoiceSettings({ ttsVoiceId: id }))
    } catch {
      queryClient.setQueryData(VOICE_SETTINGS_KEY, before)
      setFailed(true)
    }
  }

  if (!voices.data) return <div aria-busy="true" className="min-h-24" />
  if (voices.data.length === 0) return <p className="text-sm text-muted text-pretty">{t('voicesEmpty')}</p>
  return (
    <fieldset role="radiogroup" aria-labelledby={legendId} className="flex flex-col gap-1">
      <legend id={legendId} className="pb-1 text-sm font-medium">
        {t('voices')}
      </legend>
      <ul className="flex max-h-72 flex-col overflow-y-auto overscroll-contain rounded-lg border border-border">
        {voices.data.map((voice) => (
          <VoiceRow key={voice.id} voice={voice} name={legendId} checked={voice.id === selected} onPick={() => void pick(voice.id)} />
        ))}
      </ul>
      <p role="alert" className="text-sm font-medium text-warn empty:hidden">
        {failed ? t('saveFailed') : ''}
      </p>
    </fieldset>
  )
}

function VoiceRow(p: { voice: VoiceOptionDTO; name: string; checked: boolean; onPick(): void }) {
  const t = useTranslations('settings.voice.eleven')
  const id = `${p.name}-${p.voice.id}`
  return (
    <li className="flex items-center gap-3 border-b border-border px-3 py-1.5 last:border-b-0">
      <input
        type="radio"
        id={id}
        name={p.name}
        value={p.voice.id}
        checked={p.checked}
        onChange={p.onPick}
        className="size-4 shrink-0 cursor-pointer accent-accent"
      />
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-baseline gap-x-2">
        <span className="font-medium" dir="auto">
          {p.voice.name}
        </span>
        {p.voice.accent && (
          <span className="text-sm text-muted" dir="auto">
            {p.voice.accent}
          </span>
        )}
      </label>
      <PreviewButton
        ns="settings.voice.eleven"
        label={t('previewNamed', { name: p.voice.name })}
        preview={(api) => api.previewVoice({ voiceId: p.voice.id })}
      />
    </li>
  )
}

function PreviewButton(p: { ns: KeyNs; label: string; preview(api: AllemniApi): Promise<SpeakDTO> }) {
  const t = useTranslations(p.ns)
  const tFallback = useTranslations('common.voiceFallback')
  const api = useApi()
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function play() {
    setPending(true)
    setProblem(null)
    try {
      const clip = await p.preview(api)
      if (clip.url === null) return setProblem(t('previewError'))
      // A fallback clip is the Mac voice, not this one; say why instead of passing it off as a preview.
      if (clip.fellBack) return setProblem(tFallback(voiceFallbackKey(clip.fellBack, clip.fellBackFrom)))
      // At 1×: a Google preview is already made at the learner's speed.
      await new Audio(clip.url).play()
    } catch {
      setProblem(t('previewError'))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex shrink-0 flex-col items-end">
      <Button variant="ghost" aria-label={p.label} pending={pending} onClick={() => void play()}>
        {t('preview')}
      </Button>
      <p role="alert" className="text-xs font-medium text-warn empty:hidden">
        {problem ?? ''}
      </p>
    </div>
  )
}

function RemoveKeyDialog({ ns, remove: clear, onClose }: { ns: KeyNs; remove(api: AllemniApi): Promise<VoiceSettingsDTO>; onClose(): void }) {
  const t = useTranslations(ns)
  const api = useApi()
  const apply = useApplySettings()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  async function remove() {
    setPending(true)
    setFailed(false)
    try {
      await apply(() => clear(api))
      onClose()
    } catch {
      setFailed(true)
      setPending(false)
    }
  }

  const footer = (
    <>
      <Button variant="ghost" onClick={onClose}>
        {t('confirm.cancel')}
      </Button>
      <Button variant="primary" pending={pending} onClick={() => void remove()}>
        {t('remove')}
      </Button>
    </>
  )
  return (
    <Dialog title={t('confirm.title')} onClose={onClose} footer={footer}>
      <p className="m-0 text-pretty">{t('confirm.body')}</p>
      <p role="alert" className="m-0 text-sm font-medium text-warn empty:hidden">
        {failed ? t('confirm.failed') : ''}
      </p>
    </Dialog>
  )
}

function GoogleVoice({ settings }: { settings: VoiceSettingsDTO }) {
  const t = useTranslations('settings.voice.google')
  const [removing, setRemoving] = useState(false)

  return (
    <Stack gap="md">
      <p className="text-sm text-muted text-pretty">{t('intro')}</p>
      {settings.googleKeySet ? (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="font-medium">{t('saved')}</p>
            <Button variant="ghost" onClick={() => setRemoving(true)}>
              {t('remove')}
            </Button>
          </div>
          {settings.googleKeyRejected ? (
            <p role="alert" className="text-sm font-medium text-warn text-pretty">
              {t('keyRejected')}
            </p>
          ) : (
            // The key cannot read billing, so there is no meter: the quotas page is one link away.
            <p className="text-sm text-muted text-pretty">
              {t.rich('quota', {
                link: (chunks) => (
                  <a href={GOOGLE_QUOTAS_URL} target="_blank" rel="noreferrer" className={LINK}>
                    {chunks}
                  </a>
                ),
              })}
            </p>
          )}
          <GoogleVoicePicker selected={settings.googleVoice} />
        </>
      ) : (
        <KeyForm
          ns="settings.voice.google"
          inputName="google-cloud-api-key"
          href={GOOGLE_KEYS_URL}
          save={(api, key) => api.saveGoogleKey({ key })}
        />
      )}
      {removing && (
        <RemoveKeyDialog ns="settings.voice.google" remove={(api) => api.clearGoogleKey()} onClose={() => setRemoving(false)} />
      )}
    </Stack>
  )
}

function GoogleVoicePicker({ selected }: { selected: string | null }) {
  const t = useTranslations('settings.voice.google')
  const api = useApi()
  const queryClient = useQueryClient()
  const apply = useApplySettings()
  const voices = useQuery({ queryKey: GOOGLE_VOICES_KEY, queryFn: () => api.listGoogleVoices() })
  const legendId = useId()
  const [failed, setFailed] = useState(false)

  async function pick(id: string) {
    const before = queryClient.getQueryData<VoiceSettingsDTO>(VOICE_SETTINGS_KEY)
    queryClient.setQueryData<VoiceSettingsDTO>(VOICE_SETTINGS_KEY, (s) => s && { ...s, googleVoice: id })
    setFailed(false)
    try {
      await apply(() => api.setVoiceSettings({ googleVoice: id }))
    } catch {
      queryClient.setQueryData(VOICE_SETTINGS_KEY, before)
      setFailed(true)
    }
  }

  if (!voices.data) return <div aria-busy="true" className="min-h-24" />
  if (voices.data.length === 0) return <p className="text-sm text-muted text-pretty">{t('voicesEmpty')}</p>
  return (
    <fieldset role="radiogroup" aria-labelledby={legendId} className="flex flex-col gap-1">
      <legend id={legendId} className="pb-1 text-sm font-medium">
        {t('voices')}
      </legend>
      <ul className="flex max-h-72 flex-col overflow-y-auto overscroll-contain rounded-lg border border-border">
        {voices.data.map((voice) => (
          <GoogleVoiceRow key={voice.id} voice={voice} name={legendId} checked={voice.id === selected} onPick={() => void pick(voice.id)} />
        ))}
      </ul>
      <p role="alert" className="text-sm font-medium text-warn empty:hidden">
        {failed ? t('saveFailed') : ''}
      </p>
    </fieldset>
  )
}

/** "Wavenet B": Google's family name and the voice's letter or name, as Google spells them. */
export function googleVoiceName(voice: GoogleVoiceDTO): string {
  const tier = GOOGLE_TIERS[voice.tier]
  return tier ? `${tier} ${voice.variant}` : voice.variant
}

function GoogleVoiceRow(p: { voice: GoogleVoiceDTO; name: string; checked: boolean; onPick(): void }) {
  const t = useTranslations('settings.voice.google')
  const id = `${p.name}-${p.voice.id}`
  const name = googleVoiceName(p.voice)
  return (
    <li className="flex items-center gap-3 border-b border-border px-3 py-1.5 last:border-b-0">
      <input
        type="radio"
        id={id}
        name={p.name}
        value={p.voice.id}
        checked={p.checked}
        onChange={p.onPick}
        className="size-4 shrink-0 cursor-pointer accent-accent"
      />
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-baseline gap-x-1">
        <bdi dir="ltr" className="font-medium">
          {name}
        </bdi>{' '}
        {p.voice.gender && <span className="text-muted">{t('withGender', { gender: t(`gender.${p.voice.gender}`) })}</span>}
      </label>
      <PreviewButton
        ns="settings.voice.google"
        label={t('previewNamed', { name })}
        preview={(api) => api.previewGoogleVoice({ voiceName: p.voice.id })}
      />
    </li>
  )
}

// Shows the new value at once; a failed save puts the old one back.
function useSaveVoice() {
  const api = useApi()
  const queryClient = useQueryClient()
  const { save, state } = useSaveUser()

  async function saveVoice(input: SettingsInput, next: Partial<Pick<VoiceStatusDTO, 'autoplay' | 'rate'>>) {
    const before = queryClient.getQueryData<VoiceStatusDTO>(VOICE_STATUS_KEY)
    queryClient.setQueryData<VoiceStatusDTO>(VOICE_STATUS_KEY, (s) => s && { ...s, ...next })
    if (!(await save(() => api.updateSettings(input)))) {
      queryClient.setQueryData(VOICE_STATUS_KEY, before)
      return
    }
    // Google makes each clip at the speed, so a kept clip url is the old speed: the next play asks again.
    if (input.voiceRate !== undefined) queryClient.removeQueries({ queryKey: SPEAK_KEY })
  }

  return { saveVoice, state }
}

function PlaybackSettings({ status, sample }: { status: VoiceStatusDTO; sample: string | undefined }) {
  const t = useTranslations('settings.voice')
  const { saveVoice, state } = useSaveVoice()
  const id = useId()
  const rateName: RateName = status.rate === RATES.slower ? 'slower' : 'normal'

  return (
    <Stack gap="md">
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          role="switch"
          id={id}
          checked={status.autoplay}
          aria-describedby={`${id}-hint`}
          onChange={(e) => {
            const autoplay = e.currentTarget.checked
            void saveVoice({ voiceAutoplay: autoplay }, { autoplay })
          }}
          className={SWITCH_INPUT}
        />
        <div className="flex flex-col">
          <label htmlFor={id} className="cursor-pointer font-medium">
            {t('autoplay')}
          </label>
          <p id={`${id}-hint`} className="text-sm text-muted text-pretty">
            {t('autoplayHint')}
          </p>
        </div>
      </div>
      <div className="flex flex-col items-start gap-1">
        <p aria-hidden="true" className="text-sm font-medium">
          {t('speed')}
        </p>
        <SegmentedControl<RateName>
          label={t('speed')}
          value={rateName}
          options={[
            { value: 'normal', label: t('rate.normal') },
            { value: 'slower', label: t('rate.slower') },
          ]}
          onChange={(name) => void saveVoice({ voiceRate: RATES[name] }, { rate: RATES[name] })}
        />
        {status.tts.provider === 'google' && <p className="text-sm text-muted text-pretty">{t('google.speedHint')}</p>}
      </div>
      <SaveStatus state={state} />
      {sample && <SampleButton text={sample} lang={status.tts.lang} rate={status.rate} />}
    </Stack>
  )
}

function SampleButton(p: { text: string; lang: string; rate: VoiceRate }) {
  const t = useTranslations('settings.voice')
  const api = useApi()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  async function play() {
    setPending(true)
    setFailed(false)
    try {
      const clip = await api.speak({ text: p.text, lang: p.lang })
      if (clip.url === null) return setFailed(true)
      const audio = new Audio(clip.url)
      // A paced clip (Google) already has the speed in it.
      audio.playbackRate = clip.paced ? 1 : p.rate
      await audio.play()
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <Stack gap="sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button variant="secondary" pending={pending} onClick={() => void play()}>
          {t('sample')}
        </Button>
        {/* dir="auto": in the Arabic UI the Turkish sample keeps its "?" at the end. */}
        <span lang={p.lang} dir="auto" className="text-muted">
          {p.text}
        </span>
      </div>
      <p role="alert" className="text-sm font-medium text-warn empty:hidden">
        {failed ? t('sampleError') : ''}
      </p>
    </Stack>
  )
}

function eventsOf(api: AllemniApi): AllemniEvents['onEvent'] | null {
  const client = api as AllemniApi & Partial<AllemniEvents>
  return typeof client.onEvent === 'function' ? client.onEvent.bind(client) : null
}

function SpeechInput({ status, onMac }: { status: VoiceStatusDTO; onMac: boolean }) {
  const t = useTranslations('settings')
  const api = useApi()
  const queryClient = useQueryClient()
  const headingId = useId()
  const [failed, setFailed] = useState(false)

  const onEvent = useEffectEvent((event: AppEvent) => {
    if (event.type !== 'stt.download') return
    if (event.status === 'running') {
      const download = { done: event.done, total: event.total }
      queryClient.setQueryData<VoiceStatusDTO>(VOICE_STATUS_KEY, (s) => s && { ...s, stt: 'downloading', download })
      return
    }
    setFailed(event.status === 'failed')
    void queryClient.invalidateQueries({ queryKey: VOICE_STATUS_KEY })
  })

  useEffect(() => {
    const listen = eventsOf(api)
    return listen?.((event) => onEvent(event))
  }, [api])

  async function run(call: () => Promise<VoiceStatusDTO>) {
    setFailed(false)
    try {
      queryClient.setQueryData(VOICE_STATUS_KEY, await call())
    } catch {
      setFailed(true)
    }
  }

  let setup = null
  if (!onMac) {
    if (!status.sttReady) setup = <p className="text-sm text-muted">{t('voice.onMac')}</p>
  } else if (status.stt === 'not_installed') {
    setup = <InstallWhisper onCheckAgain={() => void queryClient.invalidateQueries({ queryKey: VOICE_STATUS_KEY })} />
  } else if (status.stt === 'model_missing') {
    setup = <DownloadModelButton onClick={() => void run(() => api.downloadSttModel())} />
  } else if (status.stt === 'downloading') {
    setup = <DownloadProgress download={status.download} onCancel={() => void run(() => api.cancelSttDownload())} />
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="font-semibold">
        {t('voice.stt.heading')}
      </h3>
      {onMac ? (
        <SpeechProvider whisperReady={status.stt === 'ready'}>
          {status.stt !== 'downloading' && <p className="text-pretty">{t(`voice.stt.${status.stt}`)}</p>}
          {setup}
        </SpeechProvider>
      ) : (
        <>
          {/* The phone transcribes through the Mac, with whichever provider the Mac uses. */}
          <p className="text-pretty">{t(`voice.stt.${status.sttReady ? 'ready' : status.stt}`)}</p>
          {setup}
        </>
      )}
      <p role="alert" className="text-sm font-medium text-warn empty:hidden">
        {failed ? t('voice.stt.failed') : ''}
      </p>
      {/* Changed on the Mac only: setVoiceSettings is not a phone method. The phone reads the same settings. */}
      {onMac && status.sttReady && <HandsFreeSection />}
    </section>
  )
}

const PAUSES = { short: 800, normal: 1000, long: 1500 } as const satisfies Record<string, EndSilenceMs>
type PauseName = keyof typeof PAUSES

function HandsFreeSection() {
  const api = useApi()
  const settings = useQuery({ queryKey: VOICE_SETTINGS_KEY, queryFn: () => api.getVoiceSettings() })
  if (!settings.data) return <div aria-busy="true" className="min-h-24" />
  return <HandsFreeSettings settings={settings.data} />
}

// Shows the new value at once; a failed save puts the old one back.
function HandsFreeSettings({ settings }: { settings: VoiceSettingsDTO }) {
  const t = useTranslations('settings.voice.handsFree')
  const api = useApi()
  const queryClient = useQueryClient()
  const [state, setState] = useState<SaveState>('idle')
  const pauseName = (Object.keys(PAUSES) as PauseName[]).find((name) => PAUSES[name] === settings.endSilenceMs) ?? 'normal'

  async function save(input: Pick<VoiceSettingsDTO, 'handsFree'> | Pick<VoiceSettingsDTO, 'speakReplies'> | Pick<VoiceSettingsDTO, 'endSilenceMs'>) {
    const before = queryClient.getQueryData<VoiceSettingsDTO>(VOICE_SETTINGS_KEY)
    queryClient.setQueryData<VoiceSettingsDTO>(VOICE_SETTINGS_KEY, (s) => s && { ...s, ...input })
    setState('saving')
    try {
      queryClient.setQueryData(VOICE_SETTINGS_KEY, await api.setVoiceSettings(input))
      setState('saved')
    } catch {
      queryClient.setQueryData(VOICE_SETTINGS_KEY, before)
      setState('failed')
    }
  }

  return (
    <Stack gap="md" className="pt-2">
      <SettingSwitch label={t('label')} hint={t('hint')} checked={settings.handsFree} onChange={(handsFree) => void save({ handsFree })} />
      {settings.handsFree && (
        <>
          <SettingSwitch
            label={t('speakReplies')}
            hint={t('speakRepliesHint')}
            checked={settings.speakReplies}
            onChange={(speakReplies) => void save({ speakReplies })}
          />
          <div className="flex flex-col items-start gap-1">
            <p aria-hidden="true" className="text-sm font-medium">
              {t('pause')}
            </p>
            <SegmentedControl<PauseName>
              label={t('pause')}
              value={pauseName}
              options={[
                { value: 'short', label: t('short') },
                { value: 'normal', label: t('normal') },
                { value: 'long', label: t('long') },
              ]}
              onChange={(name) => void save({ endSilenceMs: PAUSES[name] })}
            />
            <p className="text-sm text-muted text-pretty">{t('pauseHint')}</p>
          </div>
        </>
      )}
      <SaveStatus state={state} />
    </Stack>
  )
}

function SettingSwitch(p: { label: string; hint: string; checked: boolean; onChange(checked: boolean): void }) {
  const id = useId()
  return (
    <div className="flex items-start gap-3">
      <input
        type="checkbox"
        role="switch"
        id={id}
        checked={p.checked}
        aria-describedby={`${id}-hint`}
        onChange={(e) => p.onChange(e.currentTarget.checked)}
        className={SWITCH_INPUT}
      />
      <div className="flex flex-col">
        <label htmlFor={id} className="cursor-pointer font-medium">
          {p.label}
        </label>
        <p id={`${id}-hint`} className="text-sm text-muted text-pretty">
          {p.hint}
        </p>
      </div>
    </div>
  )
}

// Who turns speech into text: whisper on this Mac, or ElevenLabs Scribe with the saved key.
function SpeechProvider({ whisperReady, children }: { whisperReady: boolean; children: ReactNode }) {
  const api = useApi()
  const settings = useQuery({ queryKey: VOICE_SETTINGS_KEY, queryFn: () => api.getVoiceSettings() })
  if (!settings.data) return <div aria-busy="true" className="min-h-24" />
  return (
    <SpeechProviders settings={settings.data} whisperReady={whisperReady}>
      {children}
    </SpeechProviders>
  )
}

function SpeechProviders(p: { settings: VoiceSettingsDTO; whisperReady: boolean; children: ReactNode }) {
  const t = useTranslations('settings.voice.stt.provider')
  const api = useApi()
  const apply = useApplySettings()
  // Scribe can be looked at before a key exists; the choice is saved once it can work.
  const [tab, setTab] = useState<SttProvider>(p.settings.stt)
  const [state, setState] = useState<SaveState>('idle')
  const { keySaved } = p.settings

  async function choose(next: SttProvider) {
    setTab(next)
    if (next === p.settings.stt || (next === 'elevenlabs' && !keySaved)) return
    setState('saving')
    try {
      await apply(() => api.setVoiceSettings({ stt: next }))
      setState('saved')
    } catch {
      setState('failed')
    }
  }

  return (
    <Stack gap="sm">
      <div className="flex flex-col items-start">
        <SegmentedControl<SttProvider>
          label={t('label')}
          value={tab}
          options={[
            { value: 'whisper', label: t('whisper') },
            { value: 'elevenlabs', label: t('elevenlabs') },
          ]}
          onChange={(next) => void choose(next)}
        />
      </div>
      {tab === 'whisper' ? (
        <>
          {p.children}
          {!p.whisperReady && keySaved && <p className="text-sm text-muted text-pretty">{t('standIn')}</p>}
        </>
      ) : (
        <p className="text-pretty">{t(keySaved ? 'scribeReady' : 'scribeNeedsKey')}</p>
      )}
      <SaveStatus state={state} />
    </Stack>
  )
}

function InstallWhisper({ onCheckAgain }: { onCheckAgain(): void }) {
  const t = useTranslations('settings')
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(BREW_COMMAND)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Stack gap="sm">
      <div className="flex flex-wrap items-center gap-2">
        <code dir="ltr" className="rounded-sm bg-sunken px-2 py-1 font-mono text-sm select-all">
          {BREW_COMMAND}
        </code>
        <Button variant="quiet" onClick={() => void copy()}>
          {t('voice.stt.copy')}
        </Button>
        <span role="status" className="text-sm text-muted empty:hidden">
          {copied ? t('voice.stt.copied') : ''}
        </span>
      </div>
      <Button variant="secondary" onClick={onCheckAgain} className="self-start">
        {t('checkAgain')}
      </Button>
    </Stack>
  )
}

function DownloadModelButton({ onClick }: { onClick(): void }) {
  const t = useTranslations('settings.voice.stt')
  const format = useFormatter()
  return (
    <Button variant="secondary" onClick={onClick} className="self-start">
      {t('download', { size: format.number(MODEL_MB, { style: 'unit', unit: 'megabyte' }) })}
    </Button>
  )
}

function DownloadProgress(p: { download: VoiceStatusDTO['download']; onCancel(): void }) {
  const t = useTranslations('settings.voice.stt')
  const format = useFormatter()
  const id = useId()
  const done = p.download?.done ?? 0
  const total = p.download?.total ?? MODEL_MB * 1_000_000
  const mb = (bytes: number) => format.number(bytes / 1_000_000, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 0 })

  return (
    <Stack gap="sm">
      <p id={id} className="text-pretty">
        {t('downloading')}
      </p>
      <progress aria-labelledby={id} value={done} max={total} className={progressClass} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted tabular-nums">{t('progress', { done: mb(done), total: mb(total) })}</p>
        <Button variant="quiet" onClick={p.onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </Stack>
  )
}
