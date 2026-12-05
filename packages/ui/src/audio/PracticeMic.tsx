import { useEffect, useEffectEvent, useState } from 'react'
import { useTranslations } from 'use-intl'
import { cn } from '../lib/cn'
import { MicIcon, StopIcon } from './icons'
import { MicButton, SetUpLink } from './MicButton'
import { useAutoListen, useHandsFreeSettings } from './useAutoListen'

export type PracticeMicProps = {
  onText(text: string): void
  /** Visible name before the first attempt, such as "Say it". */
  label: string
  /** Spoken language. */
  lang: string
  /** What ends before the mic opens by itself: an app clip's text or src, or a key ClipPlayer ends with endCue. */
  cue?: string
  className?: string
}

const PILL = cn(
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-border bg-card ps-3 pe-4 text-sm font-medium text-fg select-none',
  'transition-[scale,background-color] duration-150 ease-out hover:bg-hover motion-safe:active:scale-96 [-webkit-tap-highlight-color:transparent]',
  'disabled:cursor-progress disabled:opacity-45',
)

/** A practice spot's mic: push-to-talk, or with hands-free on, one attempt that opens by itself once the cue ends. */
export function PracticeMic(p: PracticeMicProps) {
  const settings = useHandsFreeSettings()
  if (!settings) return null
  if (!settings.on) return <MicButton label={p.label} lang={p.lang} onText={p.onText} className={p.className} />
  return <AutoMic {...p} endSilenceMs={settings.endSilenceMs} />
}

function AutoMic(p: PracticeMicProps & { endSilenceMs: number }) {
  const t = useTranslations('common.audio')
  const [tried, setTried] = useState(false)
  const mic = useAutoListen({
    lang: p.lang,
    endSilenceMs: p.endSilenceMs,
    cue: p.cue,
    onText: (text) => {
      setTried(true)
      p.onText(text)
    },
  })
  const open = mic.state === 'listening' || mic.state === 'hearing'

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    event.preventDefault()
    mic.stop()
  })
  useEffect(() => {
    if (!open) return
    const listener = (event: KeyboardEvent) => onKeyDown(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [open])

  return (
    <div className={cn('flex flex-col items-start gap-2', p.className)}>
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
        {open ? (
          <button type="button" aria-keyshortcuts="Escape" onClick={mic.stop} className={cn(PILL, 'border-accent bg-accent-soft')}>
            <StopIcon className="size-5 text-accent" />
            {t('autoListen.stop')}
          </button>
        ) : (
          <button type="button" disabled={mic.state === 'transcribing'} onClick={mic.start} className={PILL}>
            <MicIcon className="size-5" />
            {tried || mic.error ? t('autoListen.again') : p.label}
          </button>
        )}
        <div className="text-sm text-muted">
          <p role="status" className="flex items-center gap-2 empty:hidden">
            {open && (
              <>
                <ListeningDot />
                {t('autoListen.listening')}
              </>
            )}
            {mic.state === 'transcribing' && t('autoListen.heard')}
          </p>
          {mic.state === 'idle' && !tried && !mic.error && p.cue !== undefined && <p className="text-pretty">{t('autoListen.hint')}</p>}
        </div>
      </div>
      <div role="alert" className="flex flex-col items-start gap-2 empty:hidden">
        {mic.error && <p className="text-sm font-medium text-warn text-pretty">{t(`error.${mic.error}`)}</p>}
        {(mic.error === 'not_ready' || mic.error === 'bad_key') && <SetUpLink />}
      </div>
    </div>
  )
}

/** The pulsing dot that shows whenever the mic is open. */
export function ListeningDot() {
  return (
    <span aria-hidden="true" className="relative flex size-2 shrink-0">
      <span className="absolute inset-0 rounded-full bg-accent opacity-60 motion-safe:animate-ping" />
      <span className="relative size-2 rounded-full bg-accent" />
    </span>
  )
}
