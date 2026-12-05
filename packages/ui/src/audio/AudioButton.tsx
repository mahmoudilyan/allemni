import { SpeakInput } from '@allemni/contract'
import { canSpeak } from '@allemni/core'
import { useEffect, useEffectEvent, useRef } from 'react'
import { useTranslations } from 'use-intl'
import { cn } from '../lib/cn'
import { SpeakerIcon, StopIcon } from './icons'
import { useAudio, useVoiceStatus } from './useAudio'

export type AudioButtonProps = (
  | {
      /** Target-language text to speak with the voice for the graph's target language. */
      text: string
      src?: never
    }
  | {
      /** A recording to play as is (a Tatoeba sentence); it needs no installed voice. */
      src: string
      text?: never
    }
) & {
  /** Play once on show, when the learner turned autoplay on. */
  autoPlay?: boolean
  /** A key the caller already handles, shown as a hint and announced with aria-keyshortcuts. */
  shortcut?: string
  className?: string
}

const ICON = 'col-start-1 row-start-1 size-4 transition-[opacity,scale,filter] duration-300 ease-ui'

export function AudioButton({ text, src, autoPlay = false, shortcut, className }: AudioButtonProps) {
  const t = useTranslations('common.audio')
  const audio = useAudio()
  const status = useVoiceStatus()
  const key = src ?? text
  const pressed = audio.playing === key
  const autoPlayed = useRef(false)
  const play = () => (src === undefined ? audio.play(text) : audio.playSrc(src))

  const playOnShow = useEffectEvent(() => {
    if (autoPlayed.current || !status) return
    autoPlayed.current = true
    if (autoPlay && status.autoplay) void play()
  })
  useEffect(() => playOnShow(), [status])

  // Leaving the screen silences what this button started.
  const stopOnLeave = useEffectEvent(() => {
    if (audio.playing === key) audio.stop()
  })
  useEffect(() => () => stopOnLeave(), [])

  // A text the speak schema would refuse (a long tutor reply) or with no words to say gets no button rather than a dead one.
  if (src === undefined && (!audio.ready || !SpeakInput.shape.text.safeParse(text).success || !canSpeak(text))) return null
  return (
    <button
      type="button"
      aria-label={t('play')}
      aria-pressed={pressed}
      aria-keyshortcuts={shortcut}
      onClick={() => (pressed ? audio.stop() : void play())}
      className={cn(
        'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-full border border-input bg-card text-accent desk:min-h-8.5 desk:min-w-8.5',
        'transition-[scale,background-color] duration-150 ease-out hover:bg-accent-soft motion-safe:active:scale-96',
        'aria-pressed:border-transparent aria-pressed:bg-accent aria-pressed:text-accent-ink',
        shortcut && 'ps-3 pe-2',
        className,
      )}
    >
      <span className="grid place-items-center">
        <SpeakerIcon className={cn(ICON, pressed ? 'opacity-0 motion-safe:scale-25 motion-safe:blur-xs' : 'opacity-100')} />
        <StopIcon className={cn(ICON, pressed ? 'opacity-100' : 'opacity-0 motion-safe:scale-25 motion-safe:blur-xs')} />
      </span>
      {/* The wide button with a key hint says what a press does: play, or stop what is playing. */}
      {shortcut && (
        <span aria-hidden="true" className="text-control font-medium">
          {pressed ? t('stopShort') : t('playShort')}
        </span>
      )}
      {shortcut && (
        <kbd aria-hidden="true" className="rounded-xs border border-current/40 px-1.25 font-sans text-2xs font-medium">
          {shortcut}
        </kbd>
      )}
    </button>
  )
}
