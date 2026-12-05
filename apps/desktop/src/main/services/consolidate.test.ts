import { randomUUID } from 'node:crypto'
import type { CreatePlanInput, OnboardingInput } from '@allemni/contract'
import { FakeLlm } from '@allemni/ai'
import { localDayKey } from '@allemni/core'
import { getDocs, getFirstUser, listDrafts, openDb, recordEvidence, recordMistake, updateUser } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createAiRuntime } from '../ai/runtime'
import { createContext, type ServiceContext } from './context'
import * as fixture from './drafts.fixture'
import { createApi } from './index'

const START = new Date('2026-11-09T09:00:00Z')
const DAY_MS = 86_400_000
const INTRO = 'tr.a1.phrase_set.introductions'
const ALPHABET = 'tr.a1.pronunciation.alphabet-letters'

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud', locale: 'en', timeZone: 'Europe/Istanbul', targetLevel: 'A2', deadline: null, minutesPerDay: 20,
}

async function setup() {
  const db = await openDb({})
  let now = START
  const clock = () => now
  const llm = new FakeLlm({ chat: () => 'Merhaba!', json: () => ({ practiced: ['greetings'], mistakes: [], nextFocus: 'Ask names.' }) })
  const ctx = await createContext({ db, clock, ai: await createAiRuntime({ db, clock, override: llm }) })
  const api = createApi(ctx)
  await api.completeOnboarding(onboarding)
  const user = await getFirstUser(db)
  if (!user) throw new Error('no user')
  const userId = user.id

  /** One practised day: alphabet right, introductions wrong with the same mistake every time. */
  async function sessionOn(day: number): Promise<void> {
    now = new Date(START.getTime() + day * DAY_MS)
    const sessionDay = localDayKey(now, onboarding.timeZone)
    for (const [nodeId, correct] of [[ALPHABET, true], [INTRO, false]] as const) {
      await recordEvidence(db, { id: randomUUID(), userId, nodeId, source: 'exercise', correct, checked: true, sessionDay, at: now })
    }
    await recordMistake(db, userId, {
      id: randomUUID(), nodeId: INTRO, kind: 'missing', utterance: 'ben adı', correction: 'benim adım', source: 'exercise', at: now,
    })
    await api.completeSession({ sessionId: randomUUID() })
  }
  return { ctx, api, userId: user.id, sessionOn, setNow: (d: Date) => (now = d) }
}

/** One plan's memory documents, whether or not it is active. */
async function docsOf(ctx: ServiceContext, userId: string, goalId: string): Promise<{ scope?: string; recent?: string }> {
  const docs = await getDocs(ctx.db, userId, [goalId])
  return { scope: docs.find((d) => d.kind === 'scope')?.body, recent: docs.find((d) => d.kind === 'recent')?.body }
}

describe('consolidated memory documents', { timeout: 30_000 }, () => {
  it('Recent names a repeated mistake once with its count, and stays within 1,200 characters', async () => {
    const { api, sessionOn } = await setup()
    for (const day of [0, 1, 2]) await sessionOn(day)

    const { recent } = await api.getMemory()
    expect(recent).not.toBeNull()
    expect(recent?.length).toBeLessThanOrEqual(1200)
    expect((recent ?? '').split('"ben adı" should be "benim adım"')).toHaveLength(2)
    expect(recent).toContain('"ben adı" should be "benim adım" ×3')
    expect(recent).toContain('Sessions: 3, talks: 0')
    expect(recent).toContain('Introducing yourself ×3')
    expect(recent).toContain('Next focus: Introducing yourself')
  })

  it('Recent covers only the last 7 days and counts talks', async () => {
    const { api, sessionOn } = await setup()
    await sessionOn(0)
    await sessionOn(9)
    const { threadId } = await api.startTalk({ nodeIds: [INTRO] })
    await api.sendTalk({ threadId, submissionId: randomUUID(), text: 'Benim adım Mahmoud.' })
    await api.endTalk({ threadId })

    const { recent } = await api.getMemory()
    expect(recent).toContain('Sessions: 1, talks: 1')
    expect(recent).toContain('"ben adı" should be "benim adım" ×1')
  })

  it('Plan describes the plan just made, which is not active, and Recent starts empty for it', async () => {
    const { ctx, api, userId, sessionOn } = await setup()
    await sessionOn(0)
    const [first] = await api.listPlans()
    if (!first) throw new Error('no plan')
    const { plan } = await api.createPlan({ language: 'tr', explanationLocale: 'en', nativeLanguage: 'ar', targetLevel: 'B1', minutesPerDay: 45, start: { mode: 'known', level: 'A1' } })

    const made = await docsOf(ctx, userId, plan.id)
    expect(made.scope).toContain('Target level: B1')
    expect(made.scope).toContain('45 minutes per day')
    expect(made.scope).toContain('Started from: known level A1')
    expect(made.recent).toContain('Sessions: 0, talks: 0')

    // The plan in progress kept its own.
    const memory = await api.getMemory()
    expect(memory.scope).toContain('Language: Turkish')
    expect(memory.scope).toContain('Target level: A2')
    expect(memory.scope).toContain('20 minutes per day')
    expect(memory.scope).toMatch(/Mastered: \d+ of \d+/u)
    expect(memory.recent).toContain('Sessions: 1, talks: 0')
    expect(plan.id).not.toBe(first.id)
  })

  it("Plan lists the learner's native language, purpose and interests, in the explanation language", async () => {
    const { ctx, api, userId } = await setup()
    const details = {
      nativeLanguage: 'ar', purpose: 'live-there', interests: ['food', 'tv-series'], targetLevel: 'A2', minutesPerDay: 20, start: { mode: 'new' },
    } satisfies Omit<CreatePlanInput, 'language' | 'explanationLocale'>
    const { plan: english } = await api.createPlan({ language: 'tr', explanationLocale: 'en', ...details })
    const { scope } = await docsOf(ctx, userId, english.id)
    expect(scope).toContain('Native language: Arabic')
    expect(scope).toContain('Learning for: living there')
    expect(scope).toContain('Interests: food, TV series')

    const { plan: second } = await api.createPlan({ language: 'tr', explanationLocale: 'ar', ...details })
    const arabic = (await docsOf(ctx, userId, second.id)).scope
    expect(arabic).toContain('اللغة الأم: العربية')
    expect(arabic).toContain('الاهتمامات: الطعام، المسلسلات')
  })

  it('Preferences are global and carry no key information', async () => {
    const { ctx, api, userId, sessionOn } = await setup()
    await api.updateSettings({ voiceRate: 0.75, voiceAutoplay: false })
    await sessionOn(0)

    const { preferences } = await api.getMemory()
    expect(preferences).toContain('Explanations in: English')
    expect(preferences).toContain('Voice speed: 0.75×')
    expect(preferences).toContain('Autoplay: off')
    expect(preferences).not.toMatch(/sk-|key:/iu)
    expect((await getDocs(ctx.db, userId, ['global'])).map((d) => d.kind)).toEqual(['preferences'])
  })

  it('writes the documents in the explanation locale', async () => {
    const { api, sessionOn } = await setup()
    await api.setLocale({ locale: 'ar', scope: 'explanation' })
    await sessionOn(0)
    const { recent, scope } = await api.getMemory()
    expect(recent).toContain('الجلسات: 1')
    expect(scope).toContain('اللغة: التركية')
  })
})

describe('consolidate writes the next rung (Plan 20)', { timeout: 60_000 }, () => {
  const day = (n: number) => new Date(fixture.NOW.getTime() + n * DAY_MS)

  /** Masters `share` of a level's topics: ten right answers over two days, or a done task for a skill. */
  async function master(s: Awaited<ReturnType<typeof fixture.setup>>, level: string, share: number): Promise<void> {
    const { graph } = await s.ctx.graph()
    const nodes = graph.nodes.filter((n) => n.level === level)
    for (const node of nodes.slice(0, Math.ceil(nodes.length * share))) {
      for (let i = 0; i < 10; i++) {
        const at = day(i % 2 === 0 ? -1 : 0)
        const source = node.knowledgeType === 'skill' ? 'task' : 'review'
        await recordEvidence(s.db, { id: randomUUID(), userId: s.user.id, nodeId: node.id, source, correct: true, checked: true, sessionDay: localDayKey(at, 'Europe/Istanbul'), at })
      }
    }
  }

  const rungDrafts = async (s: Awaited<ReturnType<typeof fixture.setup>>, goalId: string) => listDrafts(s.db, s.user.id, { goalId })

  it('mastering 70% of A2 on a generated German plan with target B1 starts exactly one B1 rung draft; a second consolidate starts none', async () => {
    const s = await fixture.setup()
    const plan = await s.plan(fixture.german)
    await master(s, 'A2', 0.6)
    await s.api.completeSession({ sessionId: randomUUID() })
    expect(await rungDrafts(s, plan.id)).toEqual([])

    await master(s, 'A2', 0.75)
    await s.api.completeSession({ sessionId: randomUUID() })
    await s.api.completeSession({ sessionId: randomUUID() })
    const started = await rungDrafts(s, plan.id)
    expect(started.map((d) => d.levels)).toEqual([['B1']])
    await fixture.until(async () => (await rungDrafts(s, plan.id)).length === 0)
    expect((await s.api.listPlans()).find((p) => p.id === plan.id)?.ladder.at(-1)).toMatchObject({ level: 'B1', state: 'next', topics: 8 })
    expect(fixture.callsOf(s.llm, 'plan')).toBe(3)

    // B1 is the target: nothing more is written.
    await s.api.completeSession({ sessionId: randomUUID() })
    expect(await rungDrafts(s, plan.id)).toEqual([])
    expect(fixture.callsOf(s.llm, 'plan')).toBe(3)
  })

  it('with AI off, none; over today’s budget, none', async () => {
    const db = await openDb({})
    const first = await fixture.setup({ db })
    const plan = await first.plan(fixture.german)
    await master(first, 'A2', 1)
    await updateUser(db, first.user.id, { dailyBudgetUsd: 0.0001 })
    await first.api.completeSession({ sessionId: randomUUID() })
    expect(await rungDrafts(first, plan.id)).toEqual([])

    const off = await fixture.setup({ db, ai: false, onboard: false })
    await updateUser(db, first.user.id, { dailyBudgetUsd: 1 })
    await off.api.completeSession({ sessionId: randomUUID() })
    expect(await rungDrafts(off, plan.id)).toEqual([])
  })

  it('a seed plan never gets one', async () => {
    const s = await fixture.setup()
    const [turkishPlan] = await s.api.listPlans()
    await master(s, 'A1', 1)
    await s.api.completeSession({ sessionId: randomUUID() })
    expect(await rungDrafts(s, turkishPlan?.id ?? '')).toEqual([])
    expect(fixture.callsOf(s.llm, 'plan')).toBe(0)
  })
})
