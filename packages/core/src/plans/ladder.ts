export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
export type CefrLevel = (typeof CEFR_LEVELS)[number]

/** A topic plan's graph levels; the interface names them (Basics, Core, Applied, Mastery). */
export const STAGES = ['basics', 'core', 'applied', 'mastery'] as const
export type Stage = (typeof STAGES)[number]

export const PLAN_KINDS = ['language', 'topic'] as const
export type PlanKind = (typeof PLAN_KINDS)[number]

export const RUNG_STATES = ['done', 'now', 'next', 'unwritten'] as const
export type RungState = (typeof RUNG_STATES)[number]

export interface Rung {
  level: string
  state: RungState
}

export function levelsFor(kind: PlanKind): readonly string[] {
  return kind === 'language' ? CEFR_LEVELS : STAGES
}

/**
 * A plan's ladder, from its graph's first level through `target`. `current` is now ("You are here"); levels
 * before it, and at or before a known `start`, are done; a later level is next once it has nodes, else unwritten.
 */
export function ladderOf(a: { levels: readonly string[]; written: readonly string[]; start: string | null; target: string; current: string }): Rung[] {
  const top = a.levels.indexOf(a.target)
  const levels = top < 0 ? a.levels : a.levels.slice(0, top + 1)
  const known = a.start === null ? -1 : a.levels.indexOf(a.start)
  const current = a.levels.indexOf(a.current)
  const written = new Set(a.written)
  return levels.map((level, i): Rung => {
    if (level === a.current) return { level, state: 'now' }
    if (i <= known || (current >= 0 && i < current)) return { level, state: 'done' }
    return { level, state: written.has(level) ? 'next' : 'unwritten' }
  })
}

/** The up-to-two rungs a draft writes: after the known level (or from the first), never past `target`. */
export function firstRungs(kind: PlanKind, start: string | null, target: string): string[] {
  const levels = levelsFor(kind)
  const top = levels.indexOf(target)
  const from = kind === 'language' && start !== null ? levels.indexOf(start) + 1 : 0
  return levels.slice(from, Math.min(from + 2, top + 1))
}
