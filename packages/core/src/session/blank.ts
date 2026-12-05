/**
 * Blank breaks: 10 to 15 seconds of quiet, eyes-closed rest every 2 to 5 minutes of practice.
 * Bönstrup et al. (2019) and Buch, Cohen et al. (NIH, Cell Reports 2021) studied learning a typing
 * (motor) sequence: during short waking rests the brain replayed it about 20 times faster than real
 * time, and that replay predicted how well the skill stuck. That it carries over to words and grammar
 * is a plausible guess, not a finding, and the learner-facing copy says so.
 */

/** Practice time between two rests: the middle of the 2 to 5 minute window. */
export const BLANK_INTERVAL_MS = 3 * 60_000

/** How long one rest lasts. */
export const BLANK_DURATION_MS = 12_000

/** A rest is due once `BLANK_INTERVAL_MS` of practice has passed since the last one (or since the session began). */
export function blankDue(lastRestAt: number, now: number): boolean {
  return now - lastRestAt >= BLANK_INTERVAL_MS
}

/** A gap with no interaction longer than this is not practice: the clock starts again after it. */
export const IDLE_RESET_MS = 60_000

/** Practice time since the last rest: when it started counting, and the learner's last interaction. */
export interface PracticeClock {
  since: number
  lastActive: number
}

export function startClock(now: number): PracticeClock {
  return { since: now, lastActive: now }
}

/** Records an interaction. After more than `IDLE_RESET_MS` idle, practice counts from now. */
export function noteActivity(clock: PracticeClock, now: number): PracticeClock {
  if (now - clock.lastActive > IDLE_RESET_MS) return startClock(now)
  return { since: clock.since, lastActive: Math.max(clock.lastActive, now) }
}
