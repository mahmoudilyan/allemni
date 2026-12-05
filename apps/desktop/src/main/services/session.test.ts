import { randomUUID } from 'node:crypto'
import { ApiError, type OnboardingInput, type StepDTO } from '@allemni/contract'
import { createCardsForNode, createUser, getFirstUser, listEvidence, listDue, openDb, recentSummaries, recordEvidence, recordMistake } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createContext, type ServiceContext } from './context'
import * as fixture from './drafts.fixture'
import { learningApi } from './learning'
import { learnerContext } from './memory'
import { userApi } from './user'

const NOW = new Date('2026-11-11T09:00:00Z')
const ALPHABET = 'tr.a1.pronunciation.alphabet-letters'

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'ar',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: '2027-06-01',
  minutesPerDay: 20,
}

async function setup(): Promise<{ ctx: ServiceContext; api: ReturnType<typeof learningApi> }> {
  const ctx = await createContext({ db: await openDb({}), clock: () => NOW })
  await userApi(ctx).completeOnboarding(onboarding)
  return { ctx, api: learningApi(ctx) }
}

async function rejection(p: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await p.then(() => null, (e: unknown) => e)
  if (!(error instanceof ApiError)) throw new Error(`expected ApiError, got ${String(error)}`)
  return error
}

function step<K extends StepDTO['kind']>(steps: StepDTO[], kind: K): Extract<StepDTO, { kind: K }> {
  const found = steps.find((s): s is Extract<StepDTO, { kind: K }> => s.kind === kind)
  if (!found) throw new Error(`no ${kind} step in ${steps.map((s) => s.kind).join(', ')}`)
  return found
}

describe('learningApi sessions and reviews', () => {
  it('fresh learner session has one new step starting with tr.a1.pronunciation.alphabet-letters, explanation in explanation locale (fallback en)', async () => {
    const { api } = await setup()
    const session = await api.startSession()
    expect(session.empty).toBeNull()
    expect(session.goalMinutes).toBe(20)
    expect(session.steps).toHaveLength(1)
    const { nodes } = step(session.steps, 'new')
    // The new-node chain (Plan 3) introduces stretch nodes too: up to 4, not just the one available node.
    expect(nodes.length).toBeGreaterThan(1)
    expect(nodes.length).toBeLessThanOrEqual(4)
    expect(nodes[0]?.nodeId).toBe(ALPHABET)
    expect(session.totalMinutes).toBe(nodes.length * 2.5)
    expect(nodes[0]?.explanation).toMatchObject({ lang: 'en', fallback: true, source: 'node' })
    expect(nodes[0]?.examples[0]?.target).toBe('cami')
  })

  it('completeNewNode on alphabet-letters creates 4 cards; second call creates 0', async () => {
    const { api } = await setup()
    expect(await api.completeNewNode({ nodeId: ALPHABET })).toEqual({ cardsCreated: 4 })
    expect(await api.completeNewNode({ nodeId: ALPHABET })).toEqual({ cardsCreated: 0 })
  })

  it("after completeNewNode the next session has a reviews step with 4 cards, target 'cami' first in item order", async () => {
    const { api } = await setup()
    await api.completeNewNode({ nodeId: ALPHABET })
    const { cards } = step((await api.startSession()).steps, 'reviews')
    expect(cards.map((c) => c.target)).toEqual(['cami', 'çay', 'şeker', 'ılık / ilik'])
    expect(cards[0]).toMatchObject({ nodeId: ALPHABET, audio: true, gloss: { en: 'mosque (c = j, from Arabic جامع)' } })
  })

  it('reviews interleave topics, and only cards past their first successful review are asked for production', async () => {
    let now = NOW
    const ctx = await createContext({ db: await openDb({}), clock: () => now })
    await userApi(ctx).completeOnboarding(onboarding)
    const api = learningApi(ctx)
    const [one, two] = step((await api.startSession()).steps, 'new').nodes
    if (!one || !two) throw new Error('need two new topics')
    await api.completeNewNode({ nodeId: one.nodeId })
    await api.completeNewNode({ nodeId: two.nodeId })

    const fresh = step((await api.startSession()).steps, 'reviews').cards
    expect(new Set(fresh.map((c) => c.nodeId)).size).toBe(2)
    expect(fresh.every((c) => c.mode === 'recall')).toBe(true)
    const counts = [one, two].map((n) => fresh.filter((c) => c.nodeId === n.nodeId).length)
    const unavoidable = Math.max(0, Math.max(...counts) - Math.min(...counts) - 1)
    expect(fresh.slice(1).filter((c, i) => c.nodeId === fresh[i]?.nodeId).length).toBe(unavoidable)

    await ctx.db.$client.query(`update cards set fsrs = jsonb_set(fsrs, '{state}', '"review"')`)
    const modes = new Set<string>()
    // The order and the modes are fixed for a plan's day, so look across a few days.
    const again = step((await api.startSession()).steps, 'reviews').cards
    expect(step((await api.startSession()).steps, 'reviews').cards).toEqual(again)
    for (let day = 1; day <= 6; day++) {
      now = new Date(NOW.getTime() + day * 86_400_000)
      const [first, ...rest] = step((await api.startSession()).steps, 'reviews').cards
      // The first card is a recognition warm-up.
      expect(first?.mode).toBe('recall')
      for (const c of rest) modes.add(c.mode)
    }
    expect(modes).toEqual(new Set(['recall', 'produce']))
  })

  it('submitReview twice with same submissionId → second duplicate:true, card reviewed once', async () => {
    const { ctx, api } = await setup()
    await api.completeNewNode({ nodeId: ALPHABET })
    const [card] = step((await api.startSession()).steps, 'reviews').cards
    if (!card) throw new Error('no card')
    const input = { submissionId: randomUUID(), cardId: card.cardId, outcome: { correct: true, hintsUsed: 0, attempts: 1 } }

    const first = await api.submitReview(input)
    const second = await api.submitReview(input)
    expect(first.duplicate).toBe(false)
    expect(new Date(first.nextDue).getTime()).toBeGreaterThan(NOW.getTime())
    expect(second).toEqual({ duplicate: true, nextDue: first.nextDue })

    const user = await getFirstUser(ctx.db)
    if (!user) throw new Error('no user')
    expect(await listEvidence(ctx.db, user.id)).toHaveLength(1)
  })

  it('a half-done session resumes: a reopened session no longer contains the cards already reviewed', async () => {
    const { api } = await setup()
    await api.completeNewNode({ nodeId: ALPHABET })
    const [first] = step((await api.startSession()).steps, 'reviews').cards
    if (!first) throw new Error('no card')
    await api.submitReview({ submissionId: randomUUID(), cardId: first.cardId, outcome: { correct: true, hintsUsed: 0, attempts: 1 } })

    const { cards } = step((await api.startSession()).steps, 'reviews')
    expect(cards.map((c) => c.target)).toEqual(['çay', 'şeker', 'ılık / ilik'])
  })

  it("submitReview with another user's card id → not_found", async () => {
    const { ctx, api } = await setup()
    const other = await createUser(ctx.db, { displayName: 'Other', uiLocale: 'en', explanationLocale: 'en', timeZone: 'UTC' })
    await createCardsForNode(ctx.db, { userId: other.id, nodeId: ALPHABET, faces: [{ front: { target: 'x', audio: false }, back: { gloss: {} } }], now: NOW })
    const [foreign] = await listDue(ctx.db, other.id, NOW, 1)
    if (!foreign) throw new Error('no foreign card')

    const error = await rejection(api.submitReview({
      submissionId: randomUUID(), cardId: foreign.cardId, outcome: { correct: true, hintsUsed: 0, attempts: 1 },
    }))
    expect(error.code).toBe('not_found')
    expect(await listEvidence(ctx.db, other.id)).toEqual([])
  })

  it('completeNewNode unknown node → not_found', async () => {
    const { api } = await setup()
    expect((await rejection(api.completeNewNode({ nodeId: 'tr.a1.grammar.does-not-exist' }))).code).toBe('not_found')
  })

  it('getRoadmap returns A1 and A2 only, alphabet-letters available, a node with prereqs locked', async () => {
    const { ctx, api } = await setup()
    const roadmap = await api.getRoadmap()
    expect(roadmap.targetLevel).toBe('A2')
    expect(roadmap.levels.map((l) => l.level)).toEqual(['A1', 'A2'])

    const nodes = roadmap.levels.flatMap((l) => l.nodes)
    expect(nodes.find((n) => n.nodeId === ALPHABET)).toMatchObject({ status: 'available', level: 'A1', type: 'pronunciation' })
    const { graph } = await ctx.graph()
    const withPrereqs = graph.nodes.find((n) => n.level === 'A2' && n.prerequisites.length > 0)
    if (!withPrereqs) throw new Error('seed has no A2 node with prerequisites')
    expect(nodes.find((n) => n.nodeId === withPrereqs.id)?.status).toBe('locked')
  })
})

describe('a topic plan runs the whole method (Review Focus 6)', { timeout: 60_000 }, () => {
  /** The fixture's Go plan, made from a draft and active; prefetch requests are recorded. */
  async function topicPlan() {
    const s = await fixture.setup()
    const added: [string[], string][] = []
    s.ctx.prefetch = { add: (texts, lang) => void added.push([texts, lang]), stop: async () => {} }
    const plan = await s.plan(fixture.go)
    const { graph } = await s.ctx.graph()
    return { ...s, added, plan, graph }
  }

  it('composes new, review and practice steps with no audio prefetched; the fact set makes 4 cards from its items', async () => {
    const { api, ctx, user, plan, graph, added } = await topicPlan()
    expect(plan).toMatchObject({ kind: 'topic', active: true })
    expect(graph.targetLanguage).toBeNull()

    const first = await api.startSession()
    expect(first.steps.map((s) => s.kind)).toContain('new')
    const facts = graph.nodes.find((n) => n.type === 'fact_set' && n.level === 'basics')
    if (!facts) throw new Error('no fact set')
    expect(await api.completeNewNode({ nodeId: facts.id })).toEqual({ cardsCreated: 4 })

    // Evidence on a concept makes it "learning", so practice has a node.
    const concept = graph.nodes.find((n) => n.type === 'concept' && n.level === 'basics')
    if (!concept) throw new Error('no concept')
    await recordEvidence(ctx.db, { id: randomUUID(), userId: user.id, nodeId: concept.id, source: 'exercise', correct: false, checked: true, sessionDay: '2026-11-15', at: fixture.NOW })

    const session = await api.startSession()
    expect(session.steps.map((s) => s.kind)).toEqual(expect.arrayContaining(['reviews', 'new', 'practice']))
    expect(step(session.steps, 'reviews').cards.map((c) => c.target).sort()).toEqual(['func', 'import', 'package', 'var'])
    expect(step(session.steps, 'reviews').cards.every((c) => !c.audio)).toBe(true)
    expect(added).toEqual([])
  })

  it('cards and mistakes from another plan stay out: a Turkish card due today does not break a topic session', async () => {
    const { api, ctx, user, graph } = await topicPlan()
    // A Turkish plan's card, due now, and a recent Turkish mistake: both name nodes the topic graph lacks.
    await createCardsForNode(ctx.db, { userId: user.id, nodeId: ALPHABET, faces: [{ front: 'a', back: 'b' }], now: fixture.NOW, due: fixture.NOW })
    await recordMistake(ctx.db, user.id, { id: randomUUID(), nodeId: ALPHABET, kind: 'missing', utterance: 'x', correction: 'y', source: 'exercise', at: fixture.NOW })
    const session = await api.startSession()
    const ids = new Set(graph.nodes.map((n) => n.id))
    const named = session.steps.flatMap((s) => ('cards' in s ? s.cards.map((c) => c.nodeId) : 'node' in s && s.node ? [s.node.nodeId] : []))
    expect(named.every((id) => ids.has(id))).toBe(true)
    // The Guru's context for a talk leaves out the Turkish mistake too.
    const context = await learnerContext(ctx, user)
    expect(context).not.toContain(ALPHABET)
    expect(context).not.toContain('"x" should be "y"')
  })

  it('the day’s summary of a topic session leaves out what was done in the Turkish plan the same day', async () => {
    const { api, ctx, user, graph, plan } = await topicPlan()
    const concept = graph.nodes.find((n) => n.type === 'concept' && n.level === 'basics')
    if (!concept) throw new Error('no concept')
    const day = '2026-11-15'
    await recordEvidence(ctx.db, { id: randomUUID(), userId: user.id, nodeId: ALPHABET, source: 'exercise', correct: false, checked: true, sessionDay: day, at: fixture.NOW })
    await recordMistake(ctx.db, user.id, { id: randomUUID(), nodeId: ALPHABET, kind: 'missing', utterance: 'x', correction: 'y', source: 'exercise', at: fixture.NOW })
    await recordEvidence(ctx.db, { id: randomUUID(), userId: user.id, nodeId: concept.id, source: 'exercise', correct: true, checked: true, sessionDay: day, at: fixture.NOW })
    expect(await api.completeSession({ sessionId: randomUUID() })).toEqual({ summarized: true })
    const [summary] = await recentSummaries(ctx.db, user.id, 1, { goalId: plan.id })
    expect(summary?.summary).toMatchObject({ practiced: [concept.title.en], mistakes: [] })
    expect(JSON.stringify(summary?.summary)).not.toContain(ALPHABET)
  })

  it('refuses the placement test (topic_plan); the quick check works', async () => {
    const { api, graph } = await topicPlan()
    expect(await rejection(api.startPlacement())).toMatchObject({ code: 'invalid_input', message: 'topic_plan' })
    const facts = graph.nodes.find((n) => n.type === 'fact_set' && n.level === 'basics')
    if (!facts) throw new Error('no fact set')
    const check = await api.startQuickCheck({ nodeId: facts.id })
    expect(check.items.length).toBeGreaterThan(0)
    const result = await api.answerQuickCheck({ checkId: check.checkId, answers: {} })
    expect(result).toMatchObject({ correct: 0, assumed: false })
  })
})
