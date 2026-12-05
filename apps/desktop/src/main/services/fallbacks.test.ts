import { randomUUID } from 'node:crypto'
import { type OnboardingInput, type StepDTO } from '@allemni/contract'
import { FakeLlm, type LlmPort } from '@allemni/ai'
import type { Exercise } from '@allemni/core'
import { getFirstUser, listEvidence, openDb, saveContent } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createAiRuntime } from '../ai/runtime'
import { createContext } from './context'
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

function step<K extends StepDTO['kind']>(steps: StepDTO[], kind: K): Extract<StepDTO, { kind: K }> {
  const found = steps.find((s): s is Extract<StepDTO, { kind: K }> => s.kind === kind)
  if (!found) throw new Error(`no ${kind} step in ${steps.map((s) => s.kind).join(', ')}`)
  return found
}

const llms: [string, () => LlmPort | undefined][] = [
  ['AI off', () => undefined],
  ['budget exceeded', () => new FakeLlm({ json: () => 'budget_exceeded', chat: () => 'budget_exceeded' })],
  ['invalid output', () => new FakeLlm({ json: () => 'invalid_output', chat: () => 'invalid_output' })],
]

describe.each(llms)('fallbacks: %s', (_name, makeLlm) => {
  async function setup() {
    const db = await openDb({})
    const clock = () => NOW
    const ctx = await createContext({ db, clock, ai: await createAiRuntime({ db, clock, override: makeLlm() }) })
    const api = createApi(ctx)
    await api.completeOnboarding(onboarding)
    const user = await getFirstUser(db)
    if (!user) throw new Error('no user')
    return { ctx, api, userId: user.id }
  }

  it('startSession explanation is the node description', async () => {
    const { ctx, api } = await setup()
    const { graph } = await ctx.graph()
    const [first] = step((await api.startSession()).steps, 'new').nodes
    const node = graph.nodes.find((n) => n.id === first?.nodeId)
    expect(first?.explanation).toEqual({ text: node?.description.en, lang: 'en', fallback: true, source: 'node' })
  })

  it('getPractice serves the fallback exercises', async () => {
    const { api } = await setup()
    const practice = await api.getPractice({ nodeIds: [ALPHABET] })
    expect(practice.source).toBe('fallback')
    expect(practice.exercises.length).toBeGreaterThan(0)
  })

  it('submitExercise on a non-exact translation → ungraded, no evidence', async () => {
    const { ctx, api, userId } = await setup()
    const { graphId } = await ctx.graph()
    await saveContent(ctx.db, [{ graphId, nodeId: ALPHABET, locale: 'ar', kind: 'exercise', payload: translate, now: NOW }])
    const result = await api.submitExercise({ submissionId: randomUUID(), exerciseId: translate.id, nodeId: ALPHABET, answer: 'the mosque' })
    expect(result).toEqual({ result: 'ungraded', feedback: null, correctAnswer: 'cami', duplicate: false })
    expect(await listEvidence(ctx.db, userId)).toEqual([])
  })

  it('the AI status still answers', async () => {
    const { api } = await setup()
    expect(await api.getAiStatus()).toMatchObject({ spentTodayUsd: 0, dailyBudgetUsd: 1 })
  })
})

describe('fallbacks: budget hit mid-session', () => {
  it('the judge answers, then the budget runs out: the next answer is ungraded, kept, and nothing throws', async () => {
    let spent = false
    const llm = new FakeLlm({
      json: () => {
        if (spent) return 'budget_exceeded'
        spent = true
        return { result: 'correct', confidence: 0.95, feedback: 'Yes, a mosque is cami.', mistake: null }
      },
    })
    const db = await openDb({})
    const clock = () => NOW
    const ctx = await createContext({ db, clock, ai: await createAiRuntime({ db, clock, override: llm }) })
    const api = createApi(ctx)
    await api.completeOnboarding(onboarding)
    const user = await getFirstUser(db)
    if (!user) throw new Error('no user')
    const { graphId } = await ctx.graph()
    await saveContent(ctx.db, [{ graphId, nodeId: ALPHABET, locale: 'ar', kind: 'exercise', payload: translate, now: NOW }])

    const first = await api.submitExercise({ submissionId: randomUUID(), exerciseId: translate.id, nodeId: ALPHABET, answer: 'the cami' })
    expect(first.result).toBe('correct')
    const second = await api.submitExercise({ submissionId: randomUUID(), exerciseId: translate.id, nodeId: ALPHABET, answer: 'a cami' })
    expect(second).toMatchObject({ result: 'ungraded', correctAnswer: 'cami', duplicate: false })
    // Only the judged answer counts; the ungraded one is not held against the learner.
    expect(await listEvidence(ctx.db, user.id)).toHaveLength(1)
    // The session itself still serves its practice and its explanation.
    expect((await api.getPractice({ nodeIds: [ALPHABET] })).exercises.length).toBeGreaterThan(0)
    await expect(api.startSession()).resolves.toBeDefined()
  })
})
