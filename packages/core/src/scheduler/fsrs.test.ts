import { describe, expect, it } from 'vitest'
import { type CardState, dueCards, newCard, ratingFromOutcome, reviewCard } from './fsrs'

const now = new Date('2026-11-11T10:00:00Z')

describe('ratingFromOutcome', () => {
  it('wrong is again', () => {
    expect(ratingFromOutcome({ correct: false, hintsUsed: 0, attempts: 1, responseMs: 1000 })).toBe('again')
  })

  it('correct with hints or retries is hard', () => {
    expect(ratingFromOutcome({ correct: true, hintsUsed: 1, attempts: 1, responseMs: 1000 })).toBe('hard')
    expect(ratingFromOutcome({ correct: true, hintsUsed: 0, attempts: 2, responseMs: 1000 })).toBe('hard')
  })

  it('fast clean correct is easy', () => {
    expect(ratingFromOutcome({ correct: true, hintsUsed: 0, attempts: 1, responseMs: 3999 })).toBe('easy')
  })

  it('otherwise correct is good', () => {
    expect(ratingFromOutcome({ correct: true, hintsUsed: 0, attempts: 1, responseMs: 4000 })).toBe('good')
    expect(ratingFromOutcome({ correct: true, hintsUsed: 0, attempts: 1 })).toBe('good')
  })
})

describe('reviewCard', () => {
  it('good review pushes due into the future', () => {
    const card = reviewCard(newCard(now), 'good', now)
    expect(card.due.getTime()).toBeGreaterThan(now.getTime())
    expect(card.reps).toBe(1)
    expect(card.lastReview).toEqual(now)
  })

  it('again review sets state relearning and increments lapses', () => {
    const learned = reviewCard(newCard(now), 'good', now)
    expect(learned.state).toBe('review')
    const lapsed = reviewCard(learned, 'again', learned.due)
    expect(lapsed.state).toBe('relearning')
    expect(lapsed.lapses).toBe(learned.lapses + 1)
  })

  it('retention 0.5 throws RangeError', () => {
    expect(() => reviewCard(newCard(now), 'good', now, { retention: 0.5 })).toThrow(RangeError)
  })

  it('a learning card graduates after relearning', () => {
    const learned = reviewCard(newCard(now), 'good', now)
    const lapsed = reviewCard(learned, 'again', learned.due)
    const back = reviewCard(lapsed, 'good', lapsed.due)
    expect(back.state).toBe('review')
  })
})

describe('dueCards', () => {
  const at = (iso: string): { id: string; card: CardState } => ({ id: iso, card: { ...newCard(now), due: new Date(iso) } })

  it('dueCards orders most overdue first and respects limit', () => {
    const items = [
      at('2026-11-10T00:00:00Z'),
      at('2026-11-12T00:00:00Z'),
      at('2026-11-01T00:00:00Z'),
      at('2026-11-11T10:00:00Z'),
    ]
    expect(dueCards(items, now, 2).map((i) => i.id)).toEqual(['2026-11-01T00:00:00Z', '2026-11-10T00:00:00Z'])
    expect(dueCards(items, now, 10).map((i) => i.id)).toEqual([
      '2026-11-01T00:00:00Z',
      '2026-11-10T00:00:00Z',
      '2026-11-11T10:00:00Z',
    ])
  })
})
