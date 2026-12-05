import { blankDue, noteActivity, startClock, type PracticeClock } from '@allemni/core'
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'

/**
 * Calls `advance` now, or after a blank break when one is due. Steps call it at their own boundaries
 * (between review cards, exercises and new topics), the runner between steps.
 */
export type Boundary = (advance: () => void) => void

const BlankBoundaryContext = createContext<Boundary>((advance) => advance())

export const BlankBoundaryProvider = BlankBoundaryContext.Provider

/** The session's boundary; outside a session (a step rendered alone) it always advances at once. */
export function useBlankBoundary(): Boundary {
  return useContext(BlankBoundaryContext)
}

// Any of these counts as the learner being there; reading a long explanation scrolls or clicks now and then.
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel'] as const

/**
 * The practice clock behind blank breaks. It counts from the session's start and from the end of each
 * break; a gap of more than a minute with no interaction is not practice, so the clock starts again
 * after it (`noteActivity`). A break never starts mid-card: only at a boundary.
 */
export function useBlankBreaks(on: boolean): { boundary: Boundary; resting: boolean; endRest(): void } {
  const [resting, setResting] = useState(false)
  const clock = useRef<PracticeClock | null>(null)
  const pending = useRef<(() => void) | null>(null)
  const enabled = useRef(on)
  enabled.current = on

  useEffect(() => {
    clock.current = startClock(Date.now())
    const active = () => {
      if (clock.current) clock.current = noteActivity(clock.current, Date.now())
    }
    for (const type of ACTIVITY_EVENTS) window.addEventListener(type, active, { capture: true, passive: true })
    return () => {
      for (const type of ACTIVITY_EVENTS) window.removeEventListener(type, active, { capture: true })
    }
  }, [])

  const boundary = useCallback<Boundary>((advance) => {
    const now = Date.now()
    const current = noteActivity(clock.current ?? startClock(now), now)
    clock.current = current
    if (enabled.current && pending.current === null && blankDue(current.since, now)) {
      pending.current = advance
      setResting(true)
    } else if (pending.current !== null) {
      // A second report of the same boundary while resting: it runs when the break ends.
      pending.current = advance
    } else {
      advance()
    }
  }, [])

  const endRest = useCallback(() => {
    clock.current = startClock(Date.now())
    const advance = pending.current
    pending.current = null
    setResting(false)
    advance?.()
  }, [])

  return { boundary, resting, endRest }
}
