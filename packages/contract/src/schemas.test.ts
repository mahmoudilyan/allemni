import { describe, expect, test, vi } from 'vitest'
import {
  ApiError,
  apiFromBridge,
  CompleteNewNodeInput,
  CreatePlanInput,
  INPUT_SCHEMAS,
  INTERESTS,
  METHODS,
  PHONE_METHODS,
  OnboardingInput,
  ListPlansInput,
  PlanIdInput,
  SettingsInput,
  targetDateRange,
  UpdatePlanInput,
  SubmitReviewInput,
  unwrap,
  type AllemniBridge,
} from './index'

const validOnboarding = {
  displayName: 'Mahmoud',
  locale: 'ar',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: '2027-06-01',
  minutesPerDay: 20,
}

const validReview = {
  submissionId: '6f1c2b0e-8a4d-4c3e-9b7a-1d2e3f4a5b6c',
  cardId: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  outcome: { correct: true, hintsUsed: 0, attempts: 1 },
}

describe('OnboardingInput', () => {
  test('OnboardingInput accepts a valid Turkish A2 goal', () => {
    expect(OnboardingInput.safeParse(validOnboarding).success).toBe(true)
  })

  test.each([
    ['locale', 'fr'],
    ['timeZone', 'Mars/Base'],
    ['minutesPerDay', 4],
    ['minutesPerDay', 121],
    ['displayName', '   '],
    ['deadline', 'June'],
  ])('rejects %s: %j', (key, value) => {
    expect(OnboardingInput.safeParse({ ...validOnboarding, [key]: value }).success).toBe(false)
  })
})

describe('SettingsInput', () => {
  test('SettingsInput rejects desiredRetention 0.5 and 1.0, accepts 0.9', () => {
    expect(SettingsInput.safeParse({ desiredRetention: 0.5 }).success).toBe(false)
    expect(SettingsInput.safeParse({ desiredRetention: 1.0 }).success).toBe(false)
    expect(SettingsInput.safeParse({ desiredRetention: 0.9 }).success).toBe(true)
  })

  test('rejects {}', () => {
    expect(SettingsInput.safeParse({}).success).toBe(false)
  })
})

test('SubmitReviewInput rejects non-uuid submissionId and attempts 0', () => {
  expect(SubmitReviewInput.safeParse(validReview).success).toBe(true)
  expect(SubmitReviewInput.safeParse({ ...validReview, submissionId: 'abc' }).success).toBe(false)
  expect(
    SubmitReviewInput.safeParse({ ...validReview, outcome: { ...validReview.outcome, attempts: 0 } }).success,
  ).toBe(false)
})

test("CompleteNewNodeInput rejects 'Tr.A1.x'", () => {
  expect(CompleteNewNodeInput.safeParse({ nodeId: 'Tr.A1.x' }).success).toBe(false)
  expect(CompleteNewNodeInput.safeParse({ nodeId: 'tr.a1.pronunciation.alphabet-letters' }).success).toBe(true)
})

test('METHODS covers every INPUT_SCHEMAS key', () => {
  expect(new Set(METHODS)).toEqual(new Set(Object.keys(INPUT_SCHEMAS)))
})

test('unwrap throws ApiError with code on ok:false', () => {
  expect(unwrap({ ok: true, data: 7 })).toBe(7)
  try {
    unwrap({ ok: false, error: { code: 'not_found', message: 'no such node', issues: ['nodeId'] } })
    expect.unreachable()
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError)
    expect((e as ApiError).code).toBe('not_found')
    expect((e as ApiError).issues).toEqual(['nodeId'])
  }
})

test('apiFromBridge passes input through and unwraps', async () => {
  const completeNewNode = vi.fn(async () => ({ ok: true as const, data: { cardsCreated: 3 } }))
  const getRoadmap = vi.fn(async () => ({
    ok: false as const,
    error: { code: 'no_user' as const, message: 'onboard first' },
  }))
  const api = apiFromBridge({ completeNewNode, getRoadmap } as unknown as AllemniBridge)

  const input = { nodeId: 'tr.a1.pronunciation.alphabet-letters' }
  await expect(api.completeNewNode(input)).resolves.toEqual({ cardsCreated: 3 })
  expect(completeNewNode).toHaveBeenCalledWith(input)
  await expect(api.getRoadmap()).rejects.toMatchObject({ code: 'no_user' })
})

describe('CreatePlanInput', () => {
  const plan = { language: 'tr', explanationLocale: 'ar', nativeLanguage: 'ar', targetLevel: 'A2', minutesPerDay: 20 }

  test.each([
    [{ mode: 'known', level: 'A1' }],
    [{ mode: 'test' }],
    [{ mode: 'new' }],
  ])('accepts a %j start', (start) => {
    expect(CreatePlanInput.safeParse({ ...plan, start }).success).toBe(true)
  })

  test.each([
    ['start', { mode: 'known' }],
    ['start', { mode: 'guess' }],
    ['language', '--voice'],
    ['language', 'Turkish'],
    ['explanationLocale', 'fr'],
    ['minutesPerDay', 4],
    ['targetLevel', ''],
    ['nativeLanguage', undefined],
    ['nativeLanguage', 'xx'],
    ['purpose', 'boredom'],
    ['interests', ['food', 'cooking']],
    ['interests', ['food', 'food']],
    ['name', ''],
  ])('rejects %s: %j', (key, value) => {
    expect(CreatePlanInput.safeParse({ ...plan, start: { mode: 'new' }, [key]: value }).success).toBe(false)
  })

  test('takes the learner\'s details: name, native language, purpose, up to 5 interests and a target date', () => {
    const { min } = targetDateRange(new Date())
    const details = { name: ' Trip to Izmir ', purpose: 'travel', interests: ['food', 'travel', 'music'], targetDate: min }
    expect(CreatePlanInput.parse({ ...plan, start: { mode: 'new' }, ...details })).toMatchObject({ ...details, name: 'Trip to Izmir', nativeLanguage: 'ar' })
  })

  test('the native language must differ from the language to learn', () => {
    const result = CreatePlanInput.safeParse({ ...plan, start: { mode: 'new' }, nativeLanguage: 'tr' })
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.path).toEqual(['nativeLanguage'])
  })

  test('at most 5 interests', () => {
    expect(CreatePlanInput.safeParse({ ...plan, start: { mode: 'new' }, interests: INTERESTS.slice(0, 5) }).success).toBe(true)
    expect(CreatePlanInput.safeParse({ ...plan, start: { mode: 'new' }, interests: INTERESTS.slice(0, 6) }).success).toBe(false)
  })

  test('a target date falls between two weeks and five years from today', () => {
    const { min, max } = targetDateRange(new Date())
    const parse = (targetDate: string) => CreatePlanInput.safeParse({ ...plan, start: { mode: 'new' }, targetDate }).success
    expect(parse(min)).toBe(true)
    expect(parse(max)).toBe(true)
    expect(parse('2020-01-01')).toBe(false)
    expect(parse(new Date().toISOString().slice(0, 10))).toBe(false)
    expect(parse(`${Number(max.slice(0, 4)) + 1}${max.slice(4)}`)).toBe(false)
    expect(parse('2027-02-30')).toBe(false)
  })
})

test('targetDateRange: 14 days out to 5 years out, as day keys', () => {
  expect(targetDateRange(new Date('2026-11-14T22:00:00Z'))).toEqual({ min: '2026-11-28', max: '2031-11-14' })
})

test('PlanIdInput takes a plan uuid', () => {
  expect(PlanIdInput.safeParse({ id: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d' }).success).toBe(true)
  expect(PlanIdInput.safeParse({ id: 'plan-1' }).success).toBe(false)
})

describe('UpdatePlanInput', () => {
  const id = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'

  test('trims the name; null resets it; every other field is optional', () => {
    expect(UpdatePlanInput.parse({ id, name: '  Trip to Izmir  ' })).toEqual({ id, name: 'Trip to Izmir' })
    expect(UpdatePlanInput.parse({ id, name: null })).toEqual({ id, name: null })
    expect(UpdatePlanInput.parse({ id, targetLevel: 'B1', minutesPerDay: 120, explanationLocale: 'ar' })).toMatchObject({ minutesPerDay: 120 })
  })

  test.each([
    ['name', 'x'.repeat(61)],
    ['name', '   '],
    ['minutesPerDay', 4],
    ['minutesPerDay', 121],
    ['explanationLocale', 'fr'],
    ['targetLevel', ''],
    ['id', 'plan-1'],
    ['nativeLanguage', 'xx'],
    ['interests', INTERESTS.slice(0, 6)],
    ['targetDate', '2020-01-01'],
  ])('rejects %s: %j', (key, value) => {
    expect(UpdatePlanInput.safeParse({ id, [key]: value }).success).toBe(false)
  })

  test('purpose and target date can be cleared with null; interests with an empty list', () => {
    expect(UpdatePlanInput.parse({ id, purpose: null, targetDate: null, interests: [], nativeLanguage: 'fa' }))
      .toEqual({ id, purpose: null, targetDate: null, interests: [], nativeLanguage: 'fa' })
  })
})

test('listPlans takes nothing, or whether to include archived plans', () => {
  expect(ListPlansInput.safeParse(undefined).success).toBe(true)
  expect(ListPlansInput.parse({ includeArchived: true })).toEqual({ includeArchived: true })
  expect(ListPlansInput.safeParse({ includeArchived: 'yes' }).success).toBe(false)
})

test('plan methods are callable from the phone', () => {
  for (const m of ['listPlans', 'listLanguages', 'createPlan', 'setActivePlan', 'archivePlan', 'updatePlan', 'unarchivePlan', 'deletePlan'] as const) {
    expect(PHONE_METHODS).toContain(m)
  }
})
