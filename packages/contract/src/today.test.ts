import { describe, expect, expectTypeOf, test } from 'vitest'
import type { Weekday, WeekStart } from '@allemni/core'
import {
  CreatePlanInput,
  DraftPlanInput,
  INPUT_SCHEMAS,
  METHODS,
  MovePlanInput,
  PHONE_METHODS,
  type PlanDTO,
  PlanRefInput,
  SettingsInput,
  type TodayDTO,
  type TodayPlanDTO,
  UpdatePlanInput,
  type UserDTO,
} from './index'

const ID = '00000000-0000-4000-8000-0000000000d1'

const create = {
  language: 'tr', explanationLocale: 'en', nativeLanguage: 'ar', targetLevel: 'A2', minutesPerDay: 20, start: { mode: 'new' },
} as const
const draft = { kind: 'topic', topic: 'Backend engineering with Go', depth: 'applied', explanationLocale: 'en', nativeLanguage: 'ar', minutesPerDay: 20 } as const

describe('days on a plan', () => {
  test('UpdatePlanInput takes days 1..127 and refuses 0, 128 and a fraction', () => {
    expect(UpdatePlanInput.parse({ id: ID, days: 31 })).toEqual({ id: ID, days: 31 })
    expect(UpdatePlanInput.safeParse({ id: ID, days: 127 }).success).toBe(true)
    for (const days of [0, 128, 3.5]) expect(UpdatePlanInput.safeParse({ id: ID, days }).success).toBe(false)
  })

  test('CreatePlanInput and DraftPlanInput accept no days, or a valid mask', () => {
    expect(CreatePlanInput.parse(create).days).toBeUndefined()
    expect(CreatePlanInput.parse({ ...create, days: 31 }).days).toBe(31)
    expect(CreatePlanInput.safeParse({ ...create, days: 0 }).success).toBe(false)
    expect(DraftPlanInput.parse(draft).days).toBeUndefined()
    expect(DraftPlanInput.parse({ ...draft, days: 96 }).days).toBe(96)
    expect(DraftPlanInput.safeParse({ ...draft, days: 128 }).success).toBe(false)
  })

  test('PlanDTO carries days; plans come in order, with no position', () => {
    expectTypeOf<PlanDTO['days']>().toEqualTypeOf<number>()
    expectTypeOf<PlanDTO>().not.toHaveProperty('position')
  })
})

describe('week start', () => {
  test('SettingsInput accepts weekStart alone, null included, and refuses an unknown day', () => {
    expect(SettingsInput.parse({ weekStart: null })).toEqual({ weekStart: null })
    expect(SettingsInput.parse({ weekStart: 'sat' })).toEqual({ weekStart: 'sat' })
    expect(SettingsInput.safeParse({ weekStart: 'fri' }).success).toBe(false)
  })

  test('UserDTO has the resolved week start and the setting', () => {
    expectTypeOf<UserDTO['weekStart']>().toEqualTypeOf<WeekStart>()
    expectTypeOf<UserDTO['weekStartSetting']>().toEqualTypeOf<WeekStart | null>()
  })
})

describe('Today and order methods', () => {
  test('getPlanSetup, retryPlanSetup and getPhraseOfTheDay take nothing or a plan id', () => {
    for (const m of ['getPlanSetup', 'retryPlanSetup', 'getPhraseOfTheDay'] as const) {
      const schema = INPUT_SCHEMAS[m]
      expect(schema).toBe(PlanRefInput)
      expect(schema.safeParse(undefined).success).toBe(true)
      expect(schema.parse({ planId: ID })).toEqual({ planId: ID })
      expect(schema.safeParse({ planId: 'x' }).success).toBe(false)
    }
  })

  test('movePlan takes a plan and a direction; it stays on the Mac, getToday reaches the phone', () => {
    expect(INPUT_SCHEMAS.movePlan).toBe(MovePlanInput)
    expect(MovePlanInput.parse({ id: ID, direction: 'up' })).toEqual({ id: ID, direction: 'up' })
    expect(MovePlanInput.safeParse({ id: ID, direction: 'left' }).success).toBe(false)
    expect(INPUT_SCHEMAS.getToday.safeParse(undefined).success).toBe(true)
    expect(METHODS).toContain('getToday')
    expect(METHODS).toContain('movePlan')
    expect(PHONE_METHODS).toContain('getToday')
    expect(PHONE_METHODS).not.toContain('movePlan')
  })

  test('TodayDTO: weekday, plans in order, minutes and due', () => {
    expectTypeOf<TodayDTO['weekday']>().toEqualTypeOf<Weekday>()
    expectTypeOf<TodayDTO['plans']>().toEqualTypeOf<TodayPlanDTO[]>()
    expectTypeOf<TodayPlanDTO['nextDay']>().toEqualTypeOf<{ weekday: Weekday; inDays: number }>()
  })
})
