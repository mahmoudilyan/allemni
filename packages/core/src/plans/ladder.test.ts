import { describe, expect, it } from 'vitest'
import { CEFR_LEVELS, firstRungs, ladderOf, levelsFor, PLAN_KINDS, RUNG_STATES, STAGES } from './ladder'

describe('ladders', () => {
  it('names the levels of each kind', () => {
    expect(CEFR_LEVELS).toEqual(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'])
    expect(STAGES).toEqual(['basics', 'core', 'applied', 'mastery'])
    expect(PLAN_KINDS).toEqual(['language', 'topic'])
    expect(RUNG_STATES).toEqual(['done', 'now', 'next', 'unwritten'])
    expect(levelsFor('language')).toBe(CEFR_LEVELS)
    expect(levelsFor('topic')).toBe(STAGES)
  })

  it('a known level is done, the current level is now, unwritten levels say so', () => {
    expect(ladderOf({ levels: CEFR_LEVELS, written: ['A2'], start: 'A1', target: 'B1', current: 'A2' })).toEqual([
      { level: 'A1', state: 'done' },
      { level: 'A2', state: 'now' },
      { level: 'B1', state: 'unwritten' },
    ])
  })

  it('a written level after the current one is next; levels past the target are left out', () => {
    expect(ladderOf({ levels: CEFR_LEVELS, written: [...CEFR_LEVELS], start: null, target: 'B1', current: 'A2' })).toEqual([
      { level: 'A1', state: 'done' },
      { level: 'A2', state: 'now' },
      { level: 'B1', state: 'next' },
    ])
  })

  it('a topic with depth applied has its rungs only up to applied', () => {
    expect(ladderOf({ levels: STAGES, written: ['basics', 'core'], start: null, target: 'applied', current: 'basics' })).toEqual([
      { level: 'basics', state: 'now' },
      { level: 'core', state: 'next' },
      { level: 'applied', state: 'unwritten' },
    ])
  })

  it('the current level is now even when the learner said they knew it', () => {
    expect(ladderOf({ levels: CEFR_LEVELS, written: [...CEFR_LEVELS], start: 'A1', target: 'A2', current: 'A1' })).toEqual([
      { level: 'A1', state: 'now' },
      { level: 'A2', state: 'next' },
    ])
  })

  it('a known level not in the graph is not listed', () => {
    expect(ladderOf({ levels: ['A2', 'B1'], written: ['A2', 'B1'], start: 'A1', target: 'B1', current: 'A2' })).toEqual([
      { level: 'A2', state: 'now' },
      { level: 'B1', state: 'next' },
    ])
  })

  it('first rungs: the two after a known level, never past the target', () => {
    expect(firstRungs('language', 'B2', 'C1')).toEqual(['C1'])
    expect(firstRungs('language', null, 'C2')).toEqual(['A1', 'A2'])
    expect(firstRungs('language', 'A1', 'B2')).toEqual(['A2', 'B1'])
    expect(firstRungs('language', null, 'A1')).toEqual(['A1'])
    expect(firstRungs('topic', null, 'mastery')).toEqual(['basics', 'core'])
    expect(firstRungs('topic', null, 'basics')).toEqual(['basics'])
  })
})
