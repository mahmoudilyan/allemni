import { describe, expect, expectTypeOf, test } from 'vitest'
import {
  DraftPlanInput,
  INPUT_SCHEMAS,
  type LanguageOptionDTO,
  MakePlanInput,
  METHODS,
  PHONE_METHODS,
  PLAN_LANGUAGES,
  type PlanDraftDTO,
  PlanDraftIdInput,
  type PlanDTO,
  type PlanEstimateDTO,
  PlanTopic,
  type RungDTO,
  type SubjectDTO,
  canTeach,
} from './index'

const ID = '00000000-0000-4000-8000-0000000000d1'

const common = { explanationLocale: 'en', nativeLanguage: 'ar', minutesPerDay: 20 } as const
const topic = { kind: 'topic', topic: 'Backend engineering with Go', depth: 'applied', ...common } as const
const german = { kind: 'language', language: 'de', start: { mode: 'known', level: 'A1' }, targetLevel: 'B1', ...common } as const

const DRAFT_METHODS = [
  'estimatePlan', 'draftPlan', 'listPlanDrafts', 'getPlanDraft', 'cancelPlanDraft', 'rewritePlanDraft', 'discardPlanDraft', 'makePlanFromDraft', 'writeNextRung',
] as const

describe('DraftPlanInput', () => {
  test('accepts a topic and a language, web on by default', () => {
    expect(DraftPlanInput.parse(topic)).toEqual({ ...topic, web: true })
    expect(DraftPlanInput.parse(german)).toEqual({ ...german, web: true })
    expect(DraftPlanInput.parse({ ...german, start: { mode: 'new' }, web: false, guruId: ID, purpose: 'work', interests: ['tech'] }).web).toBe(false)
    expect(DraftPlanInput.safeParse({ ...topic, depth: 'basics' }).success).toBe(true)
  })

  test('rejects an unknown kind, an unknown language, a known level at or past the target, a long topic, and the native language', () => {
    expect(DraftPlanInput.safeParse({ ...topic, kind: 'exam' }).success).toBe(false)
    expect(DraftPlanInput.safeParse({ ...german, language: 'xx' }).success).toBe(false)
    expect(DraftPlanInput.safeParse({ ...german, start: { mode: 'known', level: 'B1' }, targetLevel: 'A2' }).success).toBe(false)
    expect(DraftPlanInput.safeParse({ ...german, start: { mode: 'known', level: 'B1' }, targetLevel: 'B1' }).success).toBe(false)
    expect(DraftPlanInput.safeParse({ ...topic, topic: 'x'.repeat(121) }).success).toBe(false)
    expect(DraftPlanInput.safeParse({ ...topic, topic: ' a ' }).success).toBe(false)
    expect(DraftPlanInput.safeParse({ ...topic, depth: 'expert' }).success).toBe(false)
    const same = DraftPlanInput.safeParse({ ...german, nativeLanguage: 'de' })
    expect(same.success).toBe(false)
    expect(same.error?.issues[0]?.path).toEqual(['nativeLanguage'])
  })

  test('the topic is trimmed and at most 120 characters', () => {
    expect(PlanTopic.parse('  Go  ')).toBe('Go')
    expect(PlanTopic.safeParse('x'.repeat(120)).success).toBe(true)
  })

  test('the languages a plan can be made in', () => {
    expect(PLAN_LANGUAGES).toEqual(['tr', 'en', 'ar', 'de', 'es', 'fr'])
  })

  test('draft ids and making a plan', () => {
    expect(PlanDraftIdInput.safeParse({ id: ID }).success).toBe(true)
    expect(PlanDraftIdInput.safeParse({ id: 'x' }).success).toBe(false)
    expect(MakePlanInput.parse({ draftId: ID })).toEqual({ draftId: ID })
    expect(MakePlanInput.safeParse({ draftId: ID, name: '' }).success).toBe(false)
  })
})

describe('draft methods', () => {
  test('all nine are methods with input schemas, and stay on the Mac', () => {
    for (const m of DRAFT_METHODS) {
      expect(METHODS).toContain(m)
      expect(INPUT_SCHEMAS[m]).toBeDefined()
      expect(PHONE_METHODS).not.toContain(m)
    }
    expect(INPUT_SCHEMAS.estimatePlan).toBe(DraftPlanInput)
    expect(INPUT_SCHEMAS.makePlanFromDraft).toBe(MakePlanInput)
  })

  test('the phone reads plans with their kind, code and ladder', () => {
    expect(PHONE_METHODS).toContain('listPlans')
    expectTypeOf<PlanDTO['kind']>().toEqualTypeOf<'language' | 'topic'>()
    expectTypeOf<PlanDTO['ladder']>().toEqualTypeOf<RungDTO[]>()
    expectTypeOf<PlanDTO['code']>().toEqualTypeOf<string>()
    expectTypeOf<PlanDTO['language']>().toEqualTypeOf<string | null>()
    expectTypeOf<PlanDTO['origin']>().toEqualTypeOf<'seed' | 'generated'>()
    expectTypeOf<SubjectDTO['kind']>().toEqualTypeOf<'language' | 'topic'>()
    expectTypeOf<LanguageOptionDTO['offline']>().toEqualTypeOf<boolean>()
    expectTypeOf<PlanDraftDTO['estimate']>().toEqualTypeOf<PlanEstimateDTO>()
    expectTypeOf<RungDTO>().toEqualTypeOf<{ level: string; state: 'done' | 'now' | 'next' | 'unwritten'; topics: number }>()
  })
})

describe('canTeach (who may write and teach a plan)', () => {
  const guru = (speaks: string[], explainsIn: ('en' | 'ar')[], method: string) => ({ speaks, explainsIn, skills: [{ id: method, kind: 'method' as const }] })
  const ahmet = guru(['tr'], ['en', 'ar'], 'cefr-method')
  const lale = guru(['tr', 'en', 'ar', 'de', 'es', 'fr'], ['en', 'ar'], 'cefr-method')
  const deniz = guru(['en'], ['en'], 'project-method')
  const selin = guru(['ar', 'en'], ['ar', 'en'], 'worked-examples-method')
  const own = guru(['en'], [], 'paper-method')
  const tr = { kind: 'language', language: 'tr', explanationLocale: 'en' } as const
  const de = { kind: 'language', language: 'de', explanationLocale: 'en' } as const
  const goEn = { kind: 'topic', language: null, explanationLocale: 'en' } as const
  const goAr = { kind: 'topic', language: null, explanationLocale: 'ar' } as const

  test.each([
    ['Ahmet, Turkish', ahmet, tr, true],
    ['Ahmet, German', ahmet, de, false],
    ['Lale, German', lale, de, true],
    ['Ahmet, a topic', ahmet, goEn, false],
    ['Deniz, an English topic', deniz, goEn, true],
    ['Deniz, Turkish', deniz, tr, false],
    ['Deniz, an Arabic-explained topic', deniz, goAr, false],
    ['Selin, an Arabic-explained topic', selin, goAr, true],
    ['a Guru of the learner with a topic method who speaks English, an English topic', own, goEn, true],
    ['Lale (CEFR method), a topic', lale, goEn, false],
  ] as const)('%s → %s', (_, g, plan, ok) => {
    expect(canTeach(g, plan)).toBe(ok)
  })
})
