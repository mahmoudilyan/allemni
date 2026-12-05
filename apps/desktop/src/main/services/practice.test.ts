import { randomUUID } from 'node:crypto'
import { ApiError, type OnboardingInput, type StepDTO } from '@allemni/contract'
import { FakeLlm, type LlmPort } from '@allemni/ai'
import type { Exercise } from '@allemni/core'
import { getFirstUser, listEvidence, nodeIdsWithCards, openDb, saveContent } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createAiRuntime } from '../ai/runtime'
import { createContext, type ServiceContext } from './context'
import { createApi } from './index'

const NOW = new Date('2026-11-11T09:00:00Z')
const ALPHABET = 'tr.a1.pronunciation.alphabet-letters'

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'ar',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: null,
  minutesPerDay: 20,
}

const translate: Exercise = {
  id: 'gen-translate-cami',
  nodeId: ALPHABET,
  kind: 'translate',
  prompt: { en: 'mosque', ar: 'مسجد' },
  answers: ['cami'],
  sourceQuote: 'cami',
}

const grade = (result: string, confidence: number, mistake: unknown = null) => ({ result, confidence, feedback: 'Close: the word for mosque is cami.', mistake })

async function setup(llm?: LlmPort) {
  const db = await openDb({})
  const clock = () => NOW
  const ctx = await createContext({ db, clock, ai: await createAiRuntime({ db, clock, override: llm }) })
  const api = createApi(ctx)
  await api.completeOnboarding(onboarding)
  const user = await getFirstUser(db)
  if (!user) throw new Error('no user')
  return { ctx, api, userId: user.id }
}

async function storeTranslate(ctx: ServiceContext): Promise<void> {
  const { graphId } = await ctx.graph()
  await saveContent(ctx.db, [{ graphId, nodeId: ALPHABET, locale: 'ar', kind: 'exercise', payload: translate, now: NOW }])
}

async function mistakeCount(ctx: ServiceContext, userId: string): Promise<number> {
  const { rows } = await ctx.db.$client.query<{ n: number }>('select count(*)::int as n from mistakes where user_id = $1', [userId])
  return rows[0]?.n ?? -1
}

function step<K extends StepDTO['kind']>(steps: StepDTO[], kind: K): Extract<StepDTO, { kind: K }> {
  const found = steps.find((s): s is Extract<StepDTO, { kind: K }> => s.kind === kind)
  if (!found) throw new Error(`no ${kind} step in ${steps.map((s) => s.kind).join(', ')}`)
  return found
}

describe('practice', () => {
  it('wrong choose → mistake row + card created for the node, and the card face reviews in the next session', async () => {
    const { ctx, api, userId } = await setup()
    const practice = await api.getPractice({ nodeIds: [ALPHABET] })
    expect(practice.source).toBe('fallback')
    const choose = practice.exercises.find((e) => e.kind === 'choose')
    if (!choose || choose.kind !== 'choose') throw new Error('no choose exercise')
    expect(choose).not.toHaveProperty('correct')

    const results = []
    for (const answer of choose.options) {
      results.push(await api.submitExercise({ submissionId: randomUUID(), exerciseId: choose.id, nodeId: ALPHABET, answer }))
    }
    const wrong = results.find((r) => r.result === 'incorrect')
    expect(results.filter((r) => r.result === 'correct')).toHaveLength(1)
    expect(wrong).toMatchObject({ feedback: null, duplicate: false })

    expect(await mistakeCount(ctx, userId)).toBe(3)
    expect(await nodeIdsWithCards(ctx.db, userId)).toEqual(new Set([ALPHABET]))
    const evidence = await listEvidence(ctx.db, userId)
    expect(evidence.map((e) => [e.source, e.checked])).toEqual(Array(4).fill(['exercise', true]))

    const { cards } = step((await api.startSession()).steps, 'reviews')
    expect(cards).toHaveLength(1)
    expect(cards[0]).toMatchObject({ nodeId: ALPHABET, target: wrong?.correctAnswer })
  })

  it('exercises of several topics come mixed, not one topic after another', async () => {
    const { api, ctx } = await setup()
    const { graph } = await ctx.graph()
    const nodeIds = graph.nodes.filter((n) => n.items.length >= 3 && n.level === 'A1').slice(0, 2).map((n) => n.id)
    expect(nodeIds).toHaveLength(2)
    const { exercises } = await api.getPractice({ nodeIds })
    expect(new Set(exercises.map((e) => e.nodeId))).toEqual(new Set(nodeIds))
    const switches = exercises.slice(1).filter((e, i) => e.nodeId !== exercises[i]?.nodeId).length
    expect(switches).toBeGreaterThan(1)
  })

  it('same submissionId twice → one evidence row, duplicate: true', async () => {
    const { ctx, api, userId } = await setup()
    const [exercise] = (await api.getPractice({ nodeIds: [ALPHABET] })).exercises
    if (!exercise) throw new Error('no exercise')
    const input = { submissionId: randomUUID(), exerciseId: exercise.id, nodeId: ALPHABET, answer: 'nope' }

    const [first, second] = await Promise.all([api.submitExercise(input), api.submitExercise(input)])
    const third = await api.submitExercise(input)
    expect([first, second].map((r) => r.duplicate).sort()).toEqual([false, true])
    expect(third).toMatchObject({ result: first.result, correctAnswer: first.correctAnswer, duplicate: true })
    expect(await listEvidence(ctx.db, userId)).toHaveLength(1)
    expect(await mistakeCount(ctx, userId)).toBe(1)
  })

  it('stored exercises are served as generated and graded by the judge', async () => {
    const llm = new FakeLlm({ json: () => grade('incorrect', 0.95, { kind: 'misconception', correction: 'cami' }) })
    const { ctx, api, userId } = await setup(llm)
    await storeTranslate(ctx)
    const practice = await api.getPractice({ nodeIds: [ALPHABET] })
    expect(practice).toEqual({ source: 'generated', exercises: [{ id: translate.id, nodeId: ALPHABET, kind: 'translate', prompt: translate.prompt }] })

    const result = await api.submitExercise({ submissionId: randomUUID(), exerciseId: translate.id, nodeId: ALPHABET, answer: 'kilise' })
    expect(result).toEqual({
      result: 'incorrect',
      feedback: { text: 'Close: the word for mosque is cami.', lang: 'ar', fallback: false, source: 'generated' },
      correctAnswer: 'cami',
      duplicate: false,
    })
    expect(llm.calls.map((c) => c.task)).toEqual(['grade'])
    expect(await mistakeCount(ctx, userId)).toBe(1)
    expect(await listEvidence(ctx.db, userId)).toMatchObject([{ source: 'exercise', checked: true, correct: false }])
  })

  it('an exact translation is graded without the judge', async () => {
    const llm = new FakeLlm({})
    const { ctx, api } = await setup(llm)
    await storeTranslate(ctx)
    const result = await api.submitExercise({ submissionId: randomUUID(), exerciseId: translate.id, nodeId: ALPHABET, answer: ' Cami ' })
    expect(result.result).toBe('correct')
    expect(llm.calls).toEqual([])
  })

  it('judge ungraded → no evidence', async () => {
    const { ctx, api, userId } = await setup(new FakeLlm({ json: () => grade('incorrect', 0.5) }))
    await storeTranslate(ctx)
    const result = await api.submitExercise({ submissionId: randomUUID(), exerciseId: translate.id, nodeId: ALPHABET, answer: 'mabet' })
    expect(result).toMatchObject({ result: 'ungraded', correctAnswer: 'cami', duplicate: false })
    expect(await listEvidence(ctx.db, userId)).toEqual([])
    expect(await mistakeCount(ctx, userId)).toBe(0)
  })

  it('an unknown exercise → not_found', async () => {
    const { api } = await setup()
    const error: unknown = await api
      .submitExercise({ submissionId: randomUUID(), exerciseId: 'nope', nodeId: ALPHABET, answer: 'x' })
      .then(() => null, (e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).code).toBe('not_found')
  })
})
