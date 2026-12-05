import { BLANK_DURATION_MS } from '@allemni/core'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'
import { Button } from '../../primitives'

/**
 * A blank break: the whole window goes quiet for `BLANK_DURATION_MS`, then a soft chime calls the
 * learner back (their eyes are closed) and the next step opens. Skip or Escape ends it early, silently.
 */
export function BlankBreak({ onEnd }: { onEnd(): void }) {
  const t = useTranslations('session.blank')
  const headingId = useId()
  const root = useRef<HTMLDivElement>(null)
  const [left, setLeft] = useState(BLANK_DURATION_MS)
  const ended = useRef(false)
  const end = useRef(onEnd)
  end.current = onEnd
  const skip = useRef<() => void>(() => undefined)

  useEffect(() => {
    root.current?.focus()
    const startedAt = Date.now()
    const finish = (sound: boolean) => {
      if (ended.current) return
      ended.current = true
      if (sound) chime()
      end.current()
    }
    const tick = window.setInterval(() => setLeft(Math.max(0, BLANK_DURATION_MS - (Date.now() - startedAt))), 250)
    const done = window.setTimeout(() => finish(true), BLANK_DURATION_MS)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish(false)
    }
    window.addEventListener('keydown', onKey)
    skip.current = () => finish(false)
    return () => {
      window.clearInterval(tick)
      window.clearTimeout(done)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  const percent = (left / BLANK_DURATION_MS) * 100

  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex animate-fade flex-col items-center justify-center gap-6 bg-bg px-6 text-center focus:outline-none"
    >
      <h2 id={headingId} className="text-lg font-medium text-fg">
        {t('title')}
      </h2>
      <p className="max-w-sm text-muted">{t('rest')}</p>
      <p className="max-w-sm text-sm text-faint">{t('noPhone')}</p>
      <div aria-hidden="true" className="h-0.5 w-40 overflow-hidden rounded-full bg-hover">
        <div className="h-full rounded-full bg-faint" style={{ inlineSize: `${percent}%` }} />
      </div>
      <Button variant="quiet" onClick={() => skip.current()}>
        {t('skip')}
      </Button>
    </div>
  )
}

// Two soft sine notes, quiet enough not to startle someone resting with closed eyes.
function chime(): void {
  const Ctx = typeof window === 'undefined' ? undefined : window.AudioContext
  if (!Ctx) return
  try {
    const ctx = new Ctx()
    const notes = [660, 880]
    notes.forEach((frequency, i) => {
      const at = ctx.currentTime + i * 0.18
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = frequency
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(0.08, at + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.9)
      osc.connect(gain).connect(ctx.destination)
      osc.start(at)
      osc.stop(at + 0.95)
    })
    window.setTimeout(() => void ctx.close(), 1500)
  } catch {
    // No audio device: the next step still opens.
  }
}
