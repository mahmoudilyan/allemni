import {
  type CreatePlanInput,
  type DraftPlanInput,
  type Interest,
  type NativeLanguage,
  PLAN_LANGUAGES,
  type PlanStartMode,
  type Purpose,
} from '@allemni/contract'
import { CEFR_LEVELS, type CefrLevel, type Locale, type PlanKind, STAGES, type Stage, WORKDAYS } from '@allemni/core'

/** The New plan window's steps: Type · What · About · Goal · Draft. */
export const STEPS = ['type', 'what', 'about', 'goal', 'draft'] as const
export type Step = (typeof STEPS)[number]

export type Material = 'native' | 'clips' | 'own'
export const MATERIALS: Material[] = ['native', 'clips', 'own']

export const MINUTES = { min: 10, max: 60, step: 5 } as const

/**
 * The days a new plan is on Today until the learner changes them: Mon–Fri (spec §4, prototype C).
 * The owner may prefer every day (`EVERY_DAY`); this is the one place to change it.
 */
export const NEW_PLAN_DAYS: number = WORKDAYS
export const TOPIC_MAX = 120

/** What the learner says about themselves; the New plan window and Edit plan share these fields. */
export type PlanDetails = {
  nativeLanguage: NativeLanguage | null
  explanationLocale: Locale
  purpose: Purpose | null
  interests: Interest[]
}

/** Everything the learner has chosen so far in the New plan window. */
export type NewPlanState = PlanDetails & {
  kind: PlanKind
  language: string | null
  /** Where the learner is now: the first level button picked, and the level "I know {from}" names. */
  from: CefrLevel
  /** Where the learner wants to get: always after `from`. */
  to: CefrLevel
  /** Which end of the range the next level click sets. */
  picking: 'from' | 'to'
  mode: PlanStartMode
  /** A topic plan's subject, as the learner writes it. */
  topic: string
  /** The last stage a topic plan goes through. */
  depth: Stage
  /** Null: the Guru the server picks for this plan (Ahmet for Turkish, Lale for another language, a topic Guru). */
  guruId: string | null
  minutesPerDay: number
  /** The weekdays the plan is on Today: Mon = bit 0 … Sun = bit 6. */
  days: number
  /** A day key, or '' for none. */
  targetDate: string
  /** Native audio and clips are set up by the Mac once the plan exists; "own" opens the Library after. */
  materials: Record<Material, boolean>
  /** Whether the sources step may look things up on the web. */
  web: boolean
}

export function initialState(a: { locale: Locale; explanationLocale: Locale; kind?: PlanKind; guruId?: string }): NewPlanState {
  return {
    kind: a.kind ?? 'language',
    language: null,
    from: 'A1',
    to: 'A2',
    picking: 'from',
    mode: 'new',
    topic: '',
    depth: 'applied',
    guruId: a.guruId ?? null,
    nativeLanguage: a.locale === 'ar' ? 'ar' : 'en',
    explanationLocale: a.explanationLocale,
    purpose: null,
    interests: [],
    minutesPerDay: 20,
    days: NEW_PLAN_DAYS,
    targetDate: '',
    materials: { native: true, clips: true, own: false },
    web: true,
  }
}

const cefr = (level: string) => CEFR_LEVELS.findIndex((l) => l === level)

type Range = Pick<NewPlanState, 'from' | 'to' | 'picking'>

/**
 * A click on a level button (prototype `.levels`): the first click sets where the learner is now, the next one the
 * target, and so on. A target at or below "now" moves "now" instead, and C2 is only ever a target, so the target
 * always stays after "now".
 */
export function pickLevel(state: Range, level: CefrLevel): Range {
  const at = cefr(level)
  const last = CEFR_LEVELS.length - 1
  if (at === last) return { from: state.from, to: level, picking: 'from' }
  if (state.picking === 'to' && at > cefr(state.from)) return { from: state.from, to: level, picking: 'from' }
  const to = cefr(state.to) > at ? state.to : (CEFR_LEVELS[at + 1] ?? state.to)
  return { from: level, to, picking: 'to' }
}

/** The levels from "now" through the target, pressed on the level buttons. */
export function inRange(state: Pick<NewPlanState, 'from' | 'to'>, level: CefrLevel): boolean {
  const i = cefr(level)
  return i >= cefr(state.from) && i <= cefr(state.to)
}

/** The stages a topic plan goes through: Basics up to the depth picked. */
export function stagesTo(depth: Stage): Stage[] {
  return STAGES.slice(0, STAGES.indexOf(depth) + 1)
}

export function startOf(state: Pick<NewPlanState, 'mode' | 'from'>): CreatePlanInput['start'] {
  return state.mode === 'known' ? { mode: 'known', level: state.from } : { mode: state.mode }
}

const isPlanLanguage = (code: string | null): code is (typeof PLAN_LANGUAGES)[number] => PLAN_LANGUAGES.some((l) => l === code)

/** Whether a step's answers let the learner go on. */
export function stepValid(state: NewPlanState, step: Step): boolean {
  switch (step) {
    case 'type':
      return true
    case 'what':
      if (state.kind === 'topic') {
        const topic = state.topic.trim()
        return topic.length >= 2 && topic.length <= TOPIC_MAX
      }
      return state.language !== null && cefr(state.to) > cefr(state.from)
    case 'about':
      return state.nativeLanguage !== null && state.nativeLanguage !== state.language
    case 'goal':
      return state.minutesPerDay >= 5 && state.minutesPerDay <= 120
    case 'draft':
      return STEPS.slice(0, -1).every((s) => stepValid(state, s))
  }
}

function common(state: NewPlanState) {
  return {
    explanationLocale: state.explanationLocale,
    nativeLanguage: state.nativeLanguage ?? 'en',
    ...(state.purpose && { purpose: state.purpose }),
    interests: state.interests,
    ...(state.targetDate && { targetDate: state.targetDate }),
    minutesPerDay: state.minutesPerDay,
    days: state.days,
    ...(state.guruId && { guruId: state.guruId }),
    web: state.web,
  }
}

/** What `estimatePlan` and `draftPlan` get; null until every step before Draft is answered. */
export function toDraftInput(state: NewPlanState): DraftPlanInput | null {
  if (!stepValid(state, 'draft')) return null
  if (state.kind === 'topic') return { kind: 'topic', topic: state.topic.trim(), depth: state.depth, ...common(state) }
  if (!isPlanLanguage(state.language)) return null
  return { kind: 'language', language: state.language, start: startOf(state), targetLevel: state.to, ...common(state) }
}

/** The built-in course's path (`createPlan`): a language with a bundled course, without AI. */
export function toCreateInput(state: NewPlanState): CreatePlanInput | null {
  if (state.kind !== 'language' || state.language === null || state.nativeLanguage === null || !stepValid(state, 'draft')) return null
  return {
    language: state.language,
    explanationLocale: state.explanationLocale,
    nativeLanguage: state.nativeLanguage,
    ...(state.purpose && { purpose: state.purpose }),
    interests: state.interests,
    ...(state.targetDate && { targetDate: state.targetDate }),
    targetLevel: state.to,
    minutesPerDay: state.minutesPerDay,
    days: state.days,
    start: startOf(state),
    materials: { native: state.materials.native, clips: state.materials.clips },
    ...(state.guruId && { guruId: state.guruId }),
  }
}
