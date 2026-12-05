import { type Card, type Grade, Rating as FsrsRating, State, createEmptyCard, fsrs } from 'ts-fsrs'

export type Rating = 'again' | 'hard' | 'good' | 'easy'

export interface CardState {
  due: Date
  stability: number
  difficulty: number
  reps: number
  lapses: number
  state: 'new' | 'learning' | 'review' | 'relearning'
  lastReview: Date | null
}

export interface AttemptOutcome {
  correct: boolean
  hintsUsed: number
  attempts: number
  responseMs?: number
}

export const DEFAULT_RETENTION = 0.9
const MIN_RETENTION = 0.7
const MAX_RETENTION = 0.99
const EASY_RESPONSE_MS = 4000
const DAY_MS = 86_400_000

// One (re)learning step: CardState has no step index, so a single step keeps the round trip lossless.
const STEPS = ['10m'] as const

const STATES = { [State.New]: 'new', [State.Learning]: 'learning', [State.Review]: 'review', [State.Relearning]: 'relearning' } as const
const FROM_STATE = { new: State.New, learning: State.Learning, review: State.Review, relearning: State.Relearning } as const
const GRADES: Record<Rating, Grade> = {
  again: FsrsRating.Again,
  hard: FsrsRating.Hard,
  good: FsrsRating.Good,
  easy: FsrsRating.Easy,
}

export function newCard(now: Date): CardState {
  return fromFsrs(createEmptyCard(now))
}

export function ratingFromOutcome(o: AttemptOutcome): Rating {
  if (!o.correct) return 'again'
  if (o.hintsUsed > 0 || o.attempts > 1) return 'hard'
  if (o.responseMs !== undefined && o.responseMs < EASY_RESPONSE_MS) return 'easy'
  return 'good'
}

export function reviewCard(card: CardState, rating: Rating, now: Date, opts?: { retention?: number }): CardState {
  const retention = opts?.retention ?? DEFAULT_RETENTION
  if (!(retention >= MIN_RETENTION && retention <= MAX_RETENTION)) {
    throw new RangeError(`retention must be between ${MIN_RETENTION} and ${MAX_RETENTION}, got ${retention}`)
  }
  const scheduler = fsrs({ request_retention: retention, learning_steps: STEPS, relearning_steps: STEPS })
  return fromFsrs(scheduler.next(toFsrs(card), now, GRADES[rating]).card)
}

export function dueCards<T extends { card: CardState }>(items: T[], now: Date, limit: number): T[] {
  return items
    .filter((i) => i.card.due.getTime() <= now.getTime())
    .sort((a, b) => a.card.due.getTime() - b.card.due.getTime())
    .slice(0, limit)
}

function toFsrs(card: CardState): Card {
  const scheduledDays = card.lastReview ? Math.max(0, Math.round((card.due.getTime() - card.lastReview.getTime()) / DAY_MS)) : 0
  return {
    due: card.due,
    stability: card.stability,
    difficulty: card.difficulty,
    scheduled_days: scheduledDays,
    learning_steps: 0,
    reps: card.reps,
    lapses: card.lapses,
    state: FROM_STATE[card.state],
    ...(card.lastReview ? { last_review: card.lastReview } : {}),
  }
}

function fromFsrs(card: Card): CardState {
  return {
    due: card.due,
    stability: card.stability,
    difficulty: card.difficulty,
    reps: card.reps,
    lapses: card.lapses,
    state: STATES[card.state],
    lastReview: card.last_review ?? null,
  }
}
