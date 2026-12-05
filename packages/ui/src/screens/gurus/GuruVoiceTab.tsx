import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { GoogleVoiceDTO, GuruDTO, GuruVoiceDTO, SpeakDTO, VoiceOptionDTO } from '@allemni/contract'
import { useId, useState } from 'react'
import { useLocale, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useSurface } from '../../app/useAppState'
import { useVoiceSettings, useVoiceStatus } from '../../audio/useAudio'
import { voiceFallbackKey } from '../../audio/VoiceNotice'
import { Button, Icon, Panel } from '../../primitives'
import { ELEVENLABS_VOICES_KEY, GOOGLE_VOICES_KEY, googleVoiceName } from '../settings/VoiceSection'
import { invalidateGuruVoice } from './useGurus'

type Voice = NonNullable<GuruVoiceDTO>

/** `tr` for `tr-TR-Wavenet-B`. */
export const googleLang = (voiceName: string) => voiceName.split('-')[0] ?? ''

/** "Wavenet B" from the voice list, or from the name itself when the list is not at hand. */
function googleName(voiceName: string, list: GoogleVoiceDTO[] | undefined): string {
  const known = list?.find((v) => v.id === voiceName)
  return known ? googleVoiceName(known) : voiceName.split('-').slice(2).join(' ') || voiceName
}

export const sameVoice = (a: GuruVoiceDTO, b: GuruVoiceDTO) => JSON.stringify(a) === JSON.stringify(b)

/** The Voice tab of a Guru's profile: which voice it speaks in, a preview, and (on the Mac) the choice. */
export function GuruVoiceTab({ guru }: { guru: GuruDTO }) {
  const t = useTranslations('gurus')
  const api = useApi()
  const locale = useLocale()
  const onMac = useSurface() === 'desktop'
  const settings = useVoiceSettings()
  const [changing, setChanging] = useState(false)
  const google = useQuery({ queryKey: GOOGLE_VOICES_KEY, queryFn: () => api.listGoogleVoices(), enabled: onMac && Boolean(settings?.googleKeySet) })
  const eleven = useQuery({ queryKey: ELEVENLABS_VOICES_KEY, queryFn: () => api.listElevenLabsVoices(), enabled: onMac && Boolean(settings?.keySaved) })
  const lang = guru.speaks[0] ?? 'tr'
  const languageName = new Intl.DisplayNames([locale], { type: 'language' }).of(lang) ?? lang

  const nameOf = (voice: Voice): string =>
    voice.provider === 'google'
      ? googleName(voice.voiceName, google.data)
      : voice.provider === 'elevenlabs'
        ? (eleven.data?.find((v) => v.id === voice.voiceId)?.name ?? voice.voiceId)
        : t('voice.mac')

  function label(voice: GuruVoiceDTO): string {
    if (!voice) return t('voice.settings')
    if (voice.provider === 'mac') return t('voice.mac')
    if (voice.provider === 'elevenlabs') return t('voice.elevenlabs', { name: nameOf(voice) })
    const gender = google.data?.find((v) => v.id === voice.voiceName)?.gender
    return gender
      ? t('voice.googleGender', { name: nameOf(voice), gender: t(`voice.gender.${gender}`) })
      : t('voice.google', { name: nameOf(voice) })
  }

  // Why this voice cannot be used now; the clip then plays in the Settings voice. Unknown until Settings loads.
  function problem(voice: GuruVoiceDTO): string | null {
    if (!voice || !settings) return null
    if (voice.provider === 'google' && !settings.googleKeySet) return t('voice.needsGoogleKey')
    if (voice.provider === 'elevenlabs' && !settings.keySaved) return t('voice.needsElevenLabsKey')
    if (voice.provider === 'google' && googleLang(voice.voiceName) !== lang.split('-')[0]) {
      return t('voice.otherLanguage', { language: languageName })
    }
    return null
  }

  const warning = problem(guru.voice)

  return (
    <Panel className="flex flex-col gap-2 px-4 py-3.5">
      <span className="text-sm text-muted">{t('voice.title')}</span>
      <div className="flex flex-wrap items-center gap-2.5">
        {onMac && guru.voice && <PreviewButton voice={guru.voice} lang={lang} name={nameOf(guru.voice)} round />}
        <b className="min-w-0 font-medium">
          <bdi>{label(guru.voice)}</bdi>
        </b>
        <span className="flex-1" />
        {onMac && (
          <Button variant="secondary" aria-expanded={changing} onClick={() => setChanging((c) => !c)}>
            {changing ? t('voice.done') : t('voice.change')}
          </Button>
        )}
      </div>
      {warning && <p className="m-0 text-sm font-medium text-warn text-pretty">{warning}</p>}
      {changing && onMac && (
        <VoicePicker
          guru={guru}
          lang={lang}
          google={settings?.googleKeySet ? (google.data ?? []).filter((v) => googleLang(v.id) === lang.split('-')[0]) : []}
          eleven={settings?.keySaved ? (eleven.data ?? []) : []}
        />
      )}
      <p className="m-0 text-sm text-muted text-pretty">{onMac ? t('voice.note') : t('phoneOnly')}</p>
    </Panel>
  )
}

export type VoiceOption = { key: string; voice: GuruVoiceDTO; label: string; detail?: string; preview?: string }

/** The voices a Guru can have, in order: the Settings voice, the Mac voice, then the Google and ElevenLabs voices given. */
export function useVoiceOptions(google: GoogleVoiceDTO[], eleven: VoiceOptionDTO[]): VoiceOption[] {
  const t = useTranslations('gurus.voice')
  return [
    { key: 'settings', voice: null, label: t('useSettings') },
    { key: 'mac', voice: { provider: 'mac' }, label: t('mac'), preview: t('mac') },
    ...google.map((v) => ({
      key: `google:${v.id}`,
      voice: { provider: 'google' as const, voiceName: v.id },
      label: googleVoiceName(v),
      detail: [t('groupGoogle'), v.gender && t(`gender.${v.gender}`)].filter(Boolean).join(' · '),
      preview: googleVoiceName(v),
    })),
    ...eleven.map((v) => ({
      key: `eleven:${v.id}`,
      voice: { provider: 'elevenlabs' as const, voiceId: v.id },
      label: v.name,
      detail: t('groupElevenLabs'),
      preview: v.name,
    })),
  ]
}

function VoicePicker(p: { guru: GuruDTO; lang: string; google: GoogleVoiceDTO[]; eleven: VoiceOptionDTO[] }) {
  const t = useTranslations('gurus.voice')
  const api = useApi()
  const queryClient = useQueryClient()
  const legendId = useId()
  const [current, setCurrent] = useState<GuruVoiceDTO>(p.guru.voice)
  const [failed, setFailed] = useState(false)
  const options = useVoiceOptions(p.google, p.eleven)

  async function pick(voice: GuruVoiceDTO) {
    const before = current
    setCurrent(voice)
    setFailed(false)
    try {
      await api.updateGuru({ id: p.guru.id, voice })
      await invalidateGuruVoice(queryClient)
    } catch {
      setCurrent(before)
      setFailed(true)
    }
  }

  return (
    <fieldset role="radiogroup" aria-labelledby={legendId} className="m-0 flex flex-col gap-1 border-0 p-0">
      <legend id={legendId} className="pb-1 text-sm font-medium">
        {t('pickLabel', { name: p.guru.name })}
      </legend>
      <ul className="m-0 flex max-h-80 list-none flex-col overflow-y-auto overscroll-contain rounded-lg border border-border p-0">
        {options.map((o) => {
          const id = `${legendId}-${o.key}`
          return (
            <li key={o.key} className="flex items-center gap-3 border-b border-border px-3 py-1.5 last:border-b-0 max-desk:min-h-11">
              <input
                type="radio"
                id={id}
                name={legendId}
                checked={sameVoice(current, o.voice)}
                onChange={() => void pick(o.voice)}
                className="size-4 shrink-0 cursor-pointer accent-accent"
              />
              <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-baseline gap-x-1.5">
                <bdi className="font-medium">{o.label}</bdi>
                {o.detail && <span className="text-sm text-muted">{o.detail}</span>}
              </label>
              {o.voice && o.preview && <PreviewButton voice={o.voice} lang={p.lang} name={o.preview} />}
            </li>
          )
        })}
      </ul>
      <p role="alert" className="m-0 text-sm font-medium text-warn empty:hidden">
        {failed ? t('saveFailed') : ''}
      </p>
    </fieldset>
  )
}

/** Plays a short line in that voice. When the Settings voice (or the Mac) stood in, it plays and says so. */
export function PreviewButton(p: { voice: Voice; lang: string; name: string; round?: boolean; label?: string }) {
  const t = useTranslations('gurus.voice')
  const tFallback = useTranslations('common.voiceFallback')
  const api = useApi()
  const status = useVoiceStatus()
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  async function play() {
    setPending(true)
    setNotice(null)
    try {
      const clip: SpeakDTO = await api.previewGuruVoice({ voice: p.voice, lang: p.lang })
      if (clip.url === null) return setNotice(t('previewError'))
      if (clip.fellBack) setNotice(fallbackNotice(clip.fellBack, clip.fellBackFrom))
      const audio = new Audio(clip.url)
      // A paced clip (Google) is made at the learner's speed already.
      audio.playbackRate = clip.paced ? 1 : (status?.rate ?? 1)
      await audio.play()
    } catch {
      setNotice(t('previewError'))
    } finally {
      setPending(false)
    }
  }

  // previewGuruVoice says `bad_key` or `failed` when the Settings voice played for this one; a quota or
  // connection problem is the Plan 12 Mac fallback of whichever voice was used.
  function fallbackNotice(reason: NonNullable<Extract<SpeakDTO, { url: string }>['fellBack']>, from?: 'elevenlabs' | 'google') {
    if ((reason === 'bad_key' || reason === 'failed') && from) return t(`fellBack.${from}.${reason}`)
    return tFallback(voiceFallbackKey(reason, from))
  }

  const name = p.label ?? t('previewNamed', { name: p.name })
  return (
    <div className="flex shrink-0 flex-col items-end">
      {p.round ? (
        <button
          type="button"
          aria-label={name}
          aria-busy={pending || undefined}
          disabled={pending}
          onClick={() => void play()}
          className="grid size-8.5 place-items-center rounded-full border border-input bg-card text-accent transition-[background-color] duration-150 ease-ui hover:bg-hover disabled:opacity-60 max-desk:size-11"
        >
          <Icon name="speaker" />
        </button>
      ) : (
        <Button variant="ghost" aria-label={name} pending={pending} onClick={() => void play()}>
          {t('preview')}
        </Button>
      )}
      <p role="status" className="m-0 max-w-60 text-xs font-medium text-warn text-pretty empty:hidden">
        {notice ?? ''}
      </p>
    </div>
  )
}
