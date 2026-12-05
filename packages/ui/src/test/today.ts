import type { PlanDTO, TodayDTO, TodayPlanDTO } from '@allemni/contract'
import { maskOf } from '@allemni/core'
import { FAKE_PLAN, FAKE_TOPIC_PLAN } from './fakeApi'

/** Plan A: Turkish, Mon–Sat, in progress. */
export const PLAN_A: PlanDTO = { ...FAKE_PLAN, days: maskOf([0, 1, 2, 3, 4, 5]), minutesPerDay: 30 }
/** Plan B: Backend with Go, Tue, Thu and Sat. */
export const PLAN_B: PlanDTO = { ...FAKE_TOPIC_PLAN, active: false, days: maskOf([1, 3, 5]) }
/** Plan C: a second Turkish plan, Sundays only. */
export const PLAN_C: PlanDTO = {
  ...FAKE_PLAN,
  id: '00000000-0000-4000-8000-0000000000a3',
  name: 'Turkish for work',
  customName: 'Turkish for work',
  active: false,
  days: maskOf([6]),
  minutesPerDay: 15,
}

export const CARD_A: TodayPlanDTO = {
  planId: PLAN_A.id,
  today: true,
  done: false,
  due: 14,
  minutes: 30,
  next: { en: 'Two-way vowel harmony', ar: 'تناغم الحروف الصوتية' },
  steps: [
    { kind: 'reviews', minutes: 6, count: 14, title: null },
    { kind: 'new', minutes: 8, count: 1, title: { en: 'Two-way vowel harmony', ar: 'تناغم الحروف الصوتية' } },
    { kind: 'practice', minutes: 6, count: 2, title: null },
    { kind: 'talk', minutes: 6, count: 1, title: { en: 'At the café' } },
    { kind: 'task', minutes: 4, count: 1, title: { en: 'Order a çay in Turkish' } },
  ],
  empty: null,
  nextDay: { weekday: 0, inDays: 2 },
}

export const CARD_B: TodayPlanDTO = {
  planId: PLAN_B.id,
  today: true,
  done: false,
  due: 3,
  minutes: 20,
  next: { en: 'Goroutines' },
  steps: [
    { kind: 'reviews', minutes: 4, count: 3, title: null },
    { kind: 'new', minutes: 16, count: 1, title: { en: 'Goroutines' } },
  ],
  empty: null,
  nextDay: { weekday: 1, inDays: 3 },
}

export const CARD_C: TodayPlanDTO = {
  planId: PLAN_C.id,
  today: false,
  done: false,
  due: 6,
  minutes: 15,
  next: null,
  steps: [{ kind: 'reviews', minutes: 5, count: 6, title: null }],
  empty: null,
  nextDay: { weekday: 6, inDays: 1 },
}

/** Saturday: A and B are on today (50 min), C is not. */
export const SATURDAY: TodayDTO = { weekday: 5, plans: [CARD_A, CARD_B, CARD_C], minutes: 50, due: 17 }
