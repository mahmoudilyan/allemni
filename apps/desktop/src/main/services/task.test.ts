import { randomUUID } from 'node:crypto'
import { ApiError, type OnboardingInput } from '@allemni/contract'
import { FakeLlm, type LlmPort } from '@allemni/ai'
import { isMastered } from '@allemni/core'
import { getFirstUser, listEvidence, openDb } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createAiRuntime } from '../ai/runtime'
import { createContext } from './context'
import { createApi } from './index'

const NOW = new Date('2026-11-11T09:00:00Z')
const SKILL = 'tr.a1.can_do.spoken-interaction'

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'en',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: null,
  minutesPerDay: 20,
}

const questions = {
  questions: [
    { question: 'Kiminle konuştun?', gloss: 'Who did you talk to?' },
    { question: 'Ne sordun?', gloss: 'What did you ask?' },
  ],
}

const judged = (result: string, confidence = 0.95) => ({ result, confidence, feedback: 'Well done.', mistake: null })

async function setup(llm?: LlmPort) {
  const db = await openDb({})
  const clock = () => NOW
  const ctx = await createContext({ db, clock, ai: await createAiRuntime({ db, clock, override: llm }) })
  const api = createApi(ctx)
  await api.completeOnboarding(onboarding)
  const user = await getFirstUser(db)
  if (!user) throw new Error('no user')
  const mastered = async () => {
    const node = (await ctx.graph()).graph.nodes.find((n) => n.id === SKILL)
    if (!node) throw new Error('no skill node')
    return isMastered(node, await listEvidence(db, user.id), NOW)
  }
  return { ctx, api, userId: user.id, mastered }
}

describe('task', () => {
  it('self-report only → unchecked task evidence, and a skill node stays unmastered', async () => {
    const { ctx, api, userId, mastered } = await setup()
    const check = await api.startTaskCheck({ nodeId: SKILL })
    expect(check).toMatchObject({ nodeId: SKILL, questions: [] })
    expect(check.task).not.toBeNull()

    const result = await api.submitTaskReport({ submissionId: randomUUID(), checkId: check.checkId, report: 'Kafede çay sipariş ettim.', answers: {} })
    expect(result).toEqual({ verified: false, feedback: null, duplicate: false })
    expect((await listEvidence(ctx.db, userId)).map((e) => [e.source, e.checked, e.correct])).toEqual([['task', false, true]])
    expect(await mastered()).toBe(false)
  })

  it('both follow-up answers judged correct → an extra checked task row, and the skill node is mastered', async () => {
    const llm = new FakeLlm({ json: (req) => (req.task === 'generate' ? questions : judged('correct')) })
    const { ctx, api, userId, mastered } = await setup(llm)
    const check = await api.startTaskCheck({ nodeId: SKILL })
    expect(check.questions).toEqual([
      { id: 'q1', question: 'Kiminle konuştun?', gloss: 'Who did you talk to?' },
      { id: 'q2', question: 'Ne sordun?', gloss: 'What did you ask?' },
    ])

    const input = { submissionId: randomUUID(), checkId: check.checkId, report: 'Garsonla konuştum.', answers: { q1: 'Garsonla', q2: 'Çay var mı diye sordum' } }
    const result = await api.submitTaskReport(input)
    expect(result).toEqual({ verified: true, feedback: { text: 'Well done.', lang: 'en', fallback: false, source: 'generated' }, duplicate: false })
    expect((await listEvidence(ctx.db, userId)).map((e) => [e.source, e.checked, e.correct]).sort()).toEqual([
      ['task', false, true],
      ['task', true, true],
    ])
    expect(await mastered()).toBe(true)

    expect(await api.submitTaskReport(input)).toEqual({ ...result, duplicate: true })
    expect(llm.calls.filter((c) => c.task === 'grade')).toHaveLength(1)
    expect(await listEvidence(ctx.db, userId)).toHaveLength(2)
  })

  it('a missing answer or a low-confidence judgement is not proof', async () => {
    const llm = new FakeLlm({ json: (req) => (req.task === 'generate' ? questions : judged('correct', 0.5)) })
    const { api, mastered } = await setup(llm)
    const check = await api.startTaskCheck({ nodeId: SKILL })
    const lowConfidence = await api.submitTaskReport({ submissionId: randomUUID(), checkId: check.checkId, report: 'Yaptım.', answers: { q1: 'a', q2: 'b' } })
    const unanswered = await api.submitTaskReport({ submissionId: randomUUID(), checkId: check.checkId, report: 'Yaptım.', answers: { q1: 'a' } })
    expect([lowConfidence.verified, unanswered.verified]).toEqual([false, false])
    expect(await mastered()).toBe(false)
  })

  it('an unknown check → not_found', async () => {
    const { api } = await setup()
    const error = await api.submitTaskReport({ submissionId: randomUUID(), checkId: randomUUID(), report: 'x', answers: {} }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).code).toBe('not_found')
  })
})
