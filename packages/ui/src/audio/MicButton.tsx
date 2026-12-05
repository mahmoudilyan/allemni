import { useEffect, useId, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { useTranslations } from 'use-intl'
import { useNav } from '../app/useAppState'
import { cn } from '../lib/cn'
import { settingsHref } from '../screens/settings/Settings'
import { MicIcon } from './icons'
import { useVoiceStatus } from './useAudio'
import { useSpeechInput } from './useSpeechInput'

export type MicButtonProps = {
  onText(text: string): void
  /** Visible name; defaults to "Speak". */
  label?: string
  /** Spoken language; defaults to the graph's target language. */
  lang?: string
  className?: string
}

const PILL = cn(
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-border bg-surface-raised ps-3 pe-4 text-sm font-medium text-ink select-none',
  'transition-[scale,background-color] duration-150 ease-out hover:bg-surface-sunken motion-safe:active:scale-96 [-webkit-tap-highlight-color:transparent]',
)

// A press shorter than this is a tap: it starts recording and the next press stops it.
const HOLD_MS = 300

export function MicButton({ onText, label, lang, className }: MicButtonProps) {
  const t = useTranslations('common.audio')
  const common = useTranslations('common')
  const status = useVoiceStatus()
  const speech = useSpeechInput(lang ?? status?.tts.lang, onText)
  const seconds = useElapsedSeconds(speech.state === 'recording')
  const hintId = useId()
  // When the current press started the recording, the time it went down.
  const heldSince = useRef<number | null>(null)

  if (!status) return null
  // Never hidden: with no speech-to-text set up, the mic's place says where to set it up.
  if (!status.sttReady) {
    return (
      <div className={cn('flex flex-col items-start', className)}>
        <SetUpLink />
      </div>
    )
  }

  function toggle() {
    if (speech.state === 'recording') void speech.stop()
    else speech.start()
  }

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    heldSince.current = speech.state === 'idle' ? event.timeStamp : null
    toggle()
  }

  function onPointerUp(event: PointerEvent<HTMLButtonElement>) {
    const since = heldSince.current
    heldSince.current = null
    if (since !== null && event.timeStamp - since >= HOLD_MS) void speech.stop()
  }

  function onPointerCancel() {
    if (heldSince.current === null) return
    heldSince.current = null
    void speech.stop()
  }

  return (
    <div className={cn('flex flex-col items-start gap-2', className)}>
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
        <button
          type="button"
          aria-pressed={speech.state === 'recording'}
          aria-describedby={speech.state === 'idle' ? hintId : undefined}
          aria-busy={speech.state === 'transcribing' || undefined}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          // Pointer presses are handled above; a click with no pointer (keyboard, screen reader) toggles.
          onClick={(event) => event.detail === 0 && toggle()}
          onContextMenu={(event) => event.preventDefault()}
          className={cn(PILL, 'touch-none aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-accent-ink aria-busy:cursor-progress')}
        >
          <MicIcon className="size-5" />
          {label ?? t('speak')}
        </button>
        <div className="text-sm text-ink-muted tabular-nums">
          <p role="status">
            {speech.state === 'recording'
              ? t.rich('recording', { seconds, time: (chunks) => <span aria-hidden="true">{chunks}</span> })
              : speech.state === 'transcribing'
                ? t('transcribing')
                : null}
          </p>
          {speech.state === 'idle' && <p id={hintId}>{t('hint')}</p>}
        </div>
      </div>
      <div role="alert" className="flex flex-col items-start gap-2 empty:hidden">
        {speech.error && <p className="text-sm font-medium text-warning text-pretty">{t(`error.${speech.error}`)}</p>}
        {speech.canRetry && (
          <button type="button" onClick={() => void speech.retry()} className={PILL}>
            {common('action.retry')}
          </button>
        )}
        {(speech.error === 'not_ready' || speech.error === 'bad_key') && <SetUpLink />}
      </div>
    </div>
  )
}

/** Opens Settings → Voice, where whisper or ElevenLabs Scribe is set up. */
export function SetUpLink() {
  const t = useTranslations('common.audio')
  const { go } = useNav()
  const href = settingsHref('voice')

  function open(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault()
    history.replaceState(null, '', href)
    go('settings')
  }

  return (
    <a href={href} onClick={open} className={cn(PILL, 'text-ink-muted')}>
      <MicIcon className="size-5" />
      {t('setUp')}
    </a>
  )
}

function useElapsedSeconds(running: boolean): number {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (!running) return
    const startedAt = Date.now()
    setSeconds(0)
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 250)
    return () => clearInterval(timer)
  }, [running])
  return seconds
}
