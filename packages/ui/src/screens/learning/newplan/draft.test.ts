import { DraftPlanInput } from '@allemni/contract'
import { describe, expect, test } from 'vitest'
import { WORKDAYS } from '@allemni/core'
import { inRange, initialState, NEW_PLAN_DAYS, pickLevel, stagesTo, stepValid, toCreateInput, toDraftInput, type NewPlanState } from './draft'

const base = (patch: Partial<NewPlanState> = {}): NewPlanState => ({ ...initialState({ locale: 'en', explanationLocale: 'en' }), ...patch })

describe('the New plan draft', () => {
  test('the first level click sets now, the next the target; a target at or below now moves now; C2 is only a target', () => {
    let range = pickLevel({ from: 'A1', to: 'A2', picking: 'from' }, 'A1')
    expect(range).toEqual({ from: 'A1', to: 'A2', picking: 'to' })
    range = pickLevel(range, 'B1')
    expect(range).toEqual({ from: 'A1', to: 'B1', picking: 'from' })
    range = pickLevel(range, 'B2')
    expect(range).toEqual({ from: 'B2', to: 'C1', picking: 'to' })
    range = pickLevel(range, 'A2')
    expect(range).toEqual({ from: 'A2', to: 'C1', picking: 'to' })
    range = pickLevel(range, 'B1')
    expect(range).toEqual({ from: 'A2', to: 'B1', picking: 'from' })
    expect(['A1', 'A2', 'B1', 'B2'].map((l) => inRange(range, l as 'A1'))).toEqual([false, true, true, false])
    expect(pickLevel(range, 'C2')).toEqual({ from: 'A2', to: 'C2', picking: 'from' })
  })

  test('a topic goes through every stage up to its depth', () => {
    expect(stagesTo('basics')).toEqual(['basics'])
    expect(stagesTo('applied')).toEqual(['basics', 'core', 'applied'])
  })

  test('toDraftInput for a language: start, target and the learner’s details; it parses', () => {
    const input = toDraftInput(base({ language: 'de', from: 'A1', to: 'B1', mode: 'new', purpose: 'work', interests: ['food'] }))
    expect(input).toEqual({
      kind: 'language', language: 'de', start: { mode: 'new' }, targetLevel: 'B1', explanationLocale: 'en', nativeLanguage: 'en',
      purpose: 'work', interests: ['food'], minutesPerDay: 20, days: 0b0011111, web: true,
    })
    expect(DraftPlanInput.safeParse(input).success).toBe(true)
    expect(toDraftInput(base({ language: 'de', from: 'A2', to: 'B1', mode: 'known' }))).toMatchObject({ start: { mode: 'known', level: 'A2' } })
    expect(toDraftInput(base({ language: 'de', guruId: '00000000-0000-4000-8000-0000000000e2', web: false }))).toMatchObject({
      guruId: '00000000-0000-4000-8000-0000000000e2', web: false,
    })
  })

  test('toDraftInput for a topic: the trimmed topic and its depth; it parses', () => {
    const input = toDraftInput(base({ kind: 'topic', topic: '  Backend engineering with Go ', depth: 'applied', targetDate: '2027-06-01' }))
    expect(input).toEqual({
      kind: 'topic', topic: 'Backend engineering with Go', depth: 'applied', explanationLocale: 'en', nativeLanguage: 'en', interests: [],
      targetDate: '2027-06-01', minutesPerDay: 20, days: 0b0011111, web: true,
    })
    expect(DraftPlanInput.safeParse(input).success).toBe(true)
  })

  test('the days preselect Mon–Fri, the one constant NEW_PLAN_DAYS', () => {
    expect(NEW_PLAN_DAYS).toBe(WORKDAYS)
    expect(initialState({ locale: 'en', explanationLocale: 'en' }).days).toBe(NEW_PLAN_DAYS)
  })

  test('toDraftInput is null until every step is answered', () => {
    expect(toDraftInput(base())).toBeNull()
    expect(toDraftInput(base({ kind: 'topic', topic: 'x' }))).toBeNull()
    expect(toDraftInput(base({ language: 'en' }))).toBeNull()
  })

  test('stepValid per step', () => {
    expect(stepValid(base(), 'type')).toBe(true)
    expect(stepValid(base(), 'what')).toBe(false)
    expect(stepValid(base({ language: 'tr' }), 'what')).toBe(true)
    expect(stepValid(base({ kind: 'topic', topic: ' G ' }), 'what')).toBe(false)
    expect(stepValid(base({ kind: 'topic', topic: 'Go' }), 'what')).toBe(true)
    expect(stepValid(base({ kind: 'topic', topic: 'x'.repeat(121) }), 'what')).toBe(false)
    expect(stepValid(base({ language: 'tr', nativeLanguage: 'tr' }), 'about')).toBe(false)
    expect(stepValid(base({ language: 'tr', nativeLanguage: null }), 'about')).toBe(false)
    expect(stepValid(base({ kind: 'topic', topic: 'Go', nativeLanguage: 'en' }), 'about')).toBe(true)
    expect(stepValid(base({ minutesPerDay: 200 }), 'goal')).toBe(false)
    expect(stepValid(base({ language: 'tr' }), 'draft')).toBe(true)
  })

  test('toCreateInput is the built-in course’s createPlan, with materials', () => {
    expect(toCreateInput(base({ language: 'tr', mode: 'known', from: 'A1', to: 'B1', materials: { native: true, clips: false, own: true } }))).toEqual({
      language: 'tr', explanationLocale: 'en', nativeLanguage: 'en', interests: [], targetLevel: 'B1', minutesPerDay: 20, days: 0b0011111,
      start: { mode: 'known', level: 'A1' }, materials: { native: true, clips: false },
    })
    expect(toCreateInput(base({ language: 'tr', from: 'A1', to: 'B1', days: 0b1000001 }))).toMatchObject({ days: 0b1000001 })
    expect(toDraftInput(base({ kind: 'topic', topic: 'Go', days: 0b1100000 }))).toMatchObject({ days: 0b1100000 })
    expect(toCreateInput(base({ kind: 'topic', topic: 'Go' }))).toBeNull()
  })
})
