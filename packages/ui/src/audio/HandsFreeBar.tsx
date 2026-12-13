import { useEffect, useEffectEvent } from 'react'
import { useTranslations } from 'use-intl'
import { Button, cn, Kbd } from '../primitives'
import { useGuruName } from '../screens/gurus/useGurus'
import { useAudio } from './useAudio'
import type { HandsFree, HandsFreeState } from './useHandsFree'

export type HandsFreeBarProps = {
  handsFree: HandsFree
  /** The spoken language; the heard turn is tagged with it. */
  lang: string
  onTypeInstead(): void
  onPushToTalk(): void
}

// A phone has no keyboard to press them on.
const KEY_HINT = 'max-desk:hidden'

const MIC_OPEN: ReadonlySet<HandsFreeState> = new Set(['listening', 'hearing'])

// Keys typed into a field, or pressed on a control that already answers Space, are not the bar's.
const OWNS_KEYS = 'input, textarea, select, button, a[href], [contenteditable=""], [contenteditable="true"]'

/** Sits where the composer was while hands-free runs: what the mic is doing, what it heard, and the way out. */
export function HandsFreeBar({ handsFree, lang, onTypeInstead, onPushToTalk }: HandsFreeBarProps) {
  const t = useTranslations('common.audio.handsFree')
  const audio = useTranslations('common.audio')
  const common = useTranslations('common')
  const player = useAudio()
  const guru = useGuruName()
  const { state, error, heard } = handsFree
  const cutIn = state === 'speaking' && handsFree.bargeIn === true
  const open = MIC_OPEN.has(state) || cutIn

  // Space skips the reply, resumes when stopped, and pauses otherwise; the button beside it says which.
  const toggle =
    state === 'speaking'
      ? { label: t('skip'), run: player.stop }
      : state === 'paused' || state === 'error'
        ? { label: state === 'error' ? common('action.retry') : t('resume'), run: handsFree.resume }
        : { label: t('pause'), run: handsFree.pause }

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return
    if (event.target instanceof Element && event.target.closest(OWNS_KEYS)) return
    if (event.key === ' ') {
      event.preventDefault()
      toggle.run()
    } else if (event.key === 'Escape') {
      handsFree.stop()
    }
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  const message = error === 'quota' || error === 'offline' ? t(`error.${error}`) : error ? audio(`error.${error}`) : null

  return (
    <section aria-label={t('label')} className="flex flex-col gap-3 rounded-xl border border-input bg-card px-3.5 pt-3 pb-2 shadow-raised">
      <div className="flex min-h-6 items-center gap-2.5">
        <span
          aria-hidden="true"
          data-mic=""
          data-open={open}
          className={cn('size-2.5 shrink-0 rounded-full', open ? 'bg-accent motion-safe:animate-pulse' : 'bg-faint')}
        />
        <p role="status" aria-live="polite" className="font-medium">
          {t.rich(`state.${state === 'off' ? 'paused' : state}`, { guru, bdi: (chunks) => <bdi>{chunks}</bdi> })}
        </p>
      </div>

      {cutIn && <p className="text-sm text-muted text-pretty">{t('cutIn')}</p>}

      {heard !== null && (
        <p className="text-sm text-muted text-pretty">
          {t('heard')}{' '}
          <span lang={lang} dir="ltr" className="text-md text-fg">
            {heard}
          </span>
        </p>
      )}

      <div role="alert" className="empty:hidden">
        {message && <p className="text-sm font-medium text-warn text-pretty">{message}</p>}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button variant={state === 'error' ? 'primary' : 'secondary'} aria-keyshortcuts="Space" onClick={toggle.run}>
            {toggle.label}
            <Kbd aria-hidden="true" className={KEY_HINT}>
              {t('space')}
            </Kbd>
          </Button>
          <Button variant="ghost" aria-keyshortcuts="Escape" onClick={handsFree.stop}>
            {t('stop')}
            <Kbd aria-hidden="true" className={KEY_HINT}>
              {t('escape')}
            </Kbd>
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={onTypeInstead}>
            {t('typeInstead')}
          </Button>
          <Button variant="ghost" onClick={onPushToTalk}>
            {t('pushToTalk')}
          </Button>
        </div>
      </div>
    </section>
  )
}
