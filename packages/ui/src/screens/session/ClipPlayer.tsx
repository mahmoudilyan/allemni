import type { ClipDTO } from '@allemni/contract'
import { type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'use-intl'
import { endCue } from '../../audio/useAutoListen'
import { cn, Icon } from '../../primitives'

export type ClipPlayerProps = {
  clip: ClipDTO
  /** Called each time the learner starts the clip. */
  onPlay?(): void
  /** Shown in place of the plain caption line, such as the line as lookup buttons; carries its own language and direction. */
  caption?: ReactNode
}

/** The cue plays from YouTube itself; nothing is requested from YouTube until the learner presses play. */
export function ClipPlayer({ clip, onPlay, caption }: ClipPlayerProps) {
  const t = useTranslations('session.clips')
  const online = useOnline()
  const captionId = useId()
  // 0 until the first press; every press mounts a fresh frame, which restarts the cue.
  const [run, setRun] = useState(0)
  // The cue has played and a hands-free mic opened for it.
  const [yourTurn, setYourTurn] = useState(false)
  const turnTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(turnTimer.current), [])

  function play() {
    setRun((n) => n + 1)
    setYourTurn(false)
    onPlay?.()
    // The frame sends no ended event, so the turn is timed from Play: the cue's length, plus a second to load.
    clearTimeout(turnTimer.current)
    turnTimer.current = setTimeout(() => setYourTurn(endCue(clipCue(clip))), clip.endMs - clip.startMs + LOAD_MS)
  }

  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <div className={cn('relative grid aspect-video place-items-center overflow-hidden rounded-md bg-linear-135 inset-ring inset-ring-border', thumbTone(clip.videoId))}>
        {!online ? (
          <p className="px-4 text-center text-sm font-medium text-muted text-pretty">{t('offline')}</p>
        ) : run === 0 ? (
          <button
            type="button"
            aria-label={t('play')}
            aria-describedby={captionId}
            onClick={play}
            className="group absolute inset-0 grid place-items-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
          >
            {/* Over a video still, so the badge colours stay the same in light and dark themes. */}
            <span className="grid size-9.5 place-items-center rounded-full bg-[rgb(0_0_0/0.55)] text-on-media transition-[scale] duration-150 ease-out group-hover:scale-105 motion-safe:group-active:scale-96">
              <Icon name="play" className="size-4" />
            </span>
            <span aria-hidden="true" dir="ltr" className="absolute end-1.5 bottom-1.5 rounded-xs bg-[rgb(0_0_0/0.65)] px-1.25 text-2xs text-on-media tabular-nums">
              {timestamp(clip.startMs)}
            </span>
          </button>
        ) : (
          <iframe
            key={run}
            src={embedUrl(clip)}
            title={clip.title}
            sandbox="allow-scripts allow-same-origin allow-presentation"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            className="absolute inset-0 size-full border-0"
          />
        )}
        <p role="status" className="pointer-events-none absolute start-1.5 top-1.5 empty:hidden">
          {yourTurn && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[rgb(0_0_0/0.65)] ps-2 pe-2.5 py-0.5 text-xs font-medium text-on-media motion-safe:animate-fade">
              <Icon name="mic" className="size-3.5" />
              {t('yourTurn')}
            </span>
          )}
        </p>
      </div>
      <figcaption className="flex flex-col gap-1">
        {caption ? (
          <div id={captionId}>{caption}</div>
        ) : (
          <p id={captionId} lang="tr" dir="ltr" className="self-start text-sm/snug break-words">
            {clip.text}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          <span className="min-w-0 break-words">
            <bdi>{clip.title}</bdi>
            {clip.auto && ` · ${t('auto')}`}
          </span>
          {online && run > 0 && (
            <button type="button" onClick={play} className="ms-auto font-medium text-accent hover:underline">
              {t('replay')}
            </button>
          )}
        </div>
      </figcaption>
    </figure>
  )
}

const LOAD_MS = 1000

/** The key a clip's practice line waits on: ClipPlayer ends it once the cue has played (see PracticeMic). */
export const clipCue = (clip: ClipDTO) => `clip:${clip.videoId}:${clip.startMs}`

// The prototype's three placeholder gradients; a clip keeps the same one wherever it shows.
const THUMB_TONES = ['from-tile-c to-tile-d', 'from-tile-a to-tile-b', 'from-tile-b to-tile-c']

function thumbTone(videoId: string): string {
  const sum = [...videoId].reduce((n, ch) => n + ch.charCodeAt(0), 0)
  return THUMB_TONES[sum % THUMB_TONES.length] ?? ''
}

function embedUrl(clip: ClipDTO): string {
  const start = Math.floor(clip.startMs / 1000)
  const end = Math.max(start + 1, Math.ceil(clip.endMs / 1000))
  const params = new URLSearchParams({
    start: String(start),
    end: String(end),
    autoplay: '1',
    cc_load_policy: '1',
    cc_lang_pref: 'tr',
    rel: '0',
    playsinline: '1',
  })
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(clip.videoId)}?${params}`
}

function timestamp(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = String(seconds % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

function subscribeOnline(listener: () => void) {
  window.addEventListener('online', listener)
  window.addEventListener('offline', listener)
  return () => {
    window.removeEventListener('online', listener)
    window.removeEventListener('offline', listener)
  }
}

function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine)
}
