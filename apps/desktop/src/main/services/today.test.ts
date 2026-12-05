import { randomUUID } from 'node:crypto'
import type { StepDTO, TodayPlanDTO, TodayStepDTO } from '@allemni/contract'
import { type GraphNode, localDayKey, WORKDAYS } from '@allemni/core'
import { createCardsForNode, type GoalRow, listGoals, recordEvidence } from '@allemni/db'
import { describe, expect, it, vi } from 'vitest'
import * as fixture from './drafts.fixture'

const TZ = 'Europe/Istanbul'
/** Saturday 12:00 in Istanbul. */
const SAT = new Date('2026-11-14T09:00:00Z')
/** Monday 12:00 in Istanbul. */
const MON = new Date('2026-11-16T09:00:00Z')
const DAY_MS = 86_400_000

/** One card on `node`, due a day before `now`. */
async function dueCard(s: Awaited<ReturnType<typeof fixture.setup>>, node: GraphNode, now: Date): Promise<void> {
  const target = node.items[0]?.target ?? node.examples[0]?.target ?? node.id
  await createCardsForNode(s.db, {
    userId: s.user.id, nodeId: node.id, faces: [{ front: { target, audio: false }, back: { gloss: { en: target } } }], now, due: new Date(now.getTime() - DAY_MS),
  })
}

/**
 * The learner's seed Turkish plan, Mon–Fri and active, and a generated Go topic plan on every day.
 * Two Turkish cards and one Go card are due. `at` moves the clock.
 */
async function twoPlans() {
  const clock = { at: SAT }
  const s = await fixture.setup({ clock: () => clock.at })
  const [turkishGoal] = await listGoals(s.db, s.user.id)
  if (!turkishGoal) throw new Error('no seed plan')
  await s.api.updatePlan({ id: turkishGoal.id, days: WORKDAYS })
  const draft = await s.write(fixture.go)
  const { plan: goPlan } = await s.api.makePlanFromDraft({ draftId: draft.id })
  const goal = async (id: string): Promise<GoalRow> => {
    const found = (await listGoals(s.db, s.user.id)).find((g) => g.id === id)
    if (!found) throw new Error(`no goal ${id}`)
    return found
  }
  const turkishGraph = (await s.ctx.graphOf(turkishGoal)).graph
  const goGraph = (await s.ctx.graphOf(await goal(goPlan.id))).graph
  const [tr1, tr2] = turkishGraph.nodes.filter((n) => n.items.length > 0)
  const [go1] = goGraph.nodes
  if (!tr1 || !tr2 || !go1) throw new Error('graphs too small')
  for (const node of [tr1, tr2, go1]) await dueCard(s, node, SAT)
  return { s, clock, turkish: turkishGoal.id, go: goPlan.id, turkishGraph, goGraph }
}

function card(plans: TodayPlanDTO[], id: string): TodayPlanDTO {
  const found = plans.find((p) => p.planId === id)
  if (!found) throw new Error(`no card for ${id}`)
  return found
}

/** What a Today chip would say about a started session's step. */
function chipOf(step: StepDTO): TodayStepDTO {
  switch (step.kind) {
    case 'reviews':
      return { kind: 'reviews', minutes: step.minutes, count: step.cards.length, title: null }
    case 'new':
    case 'talk':
      return { kind: step.kind, minutes: step.minutes, count: step.nodes.length, title: step.nodes[0]?.title ?? null }
    case 'practice':
      return { kind: 'practice', minutes: step.minutes, count: step.nodes.length, title: null }
    case 'task':
      return { kind: 'task', minutes: step.minutes, count: 1, title: step.node.title }
  }
}

describe('getToday (Plan 14)', { timeout: 60_000 }, () => {
  it('on a Saturday a Mon–Fri plan is not today, its next day Monday; each card counts only its own topics', async () => {
    const { s, turkish, go } = await twoPlans()
    const today = await s.api.getToday()
    expect(today.weekday).toBe(5)
    expect(today.plans.map((p) => p.planId)).toEqual([turkish, go])
    const tr = card(today.plans, turkish)
    const topic = card(today.plans, go)
    expect(tr).toMatchObject({ today: false, done: false, due: 2, nextDay: { weekday: 0, inDays: 2 } })
    expect(topic).toMatchObject({ today: true, done: false, due: 1, nextDay: { weekday: 6, inDays: 1 } })
    // The Go card's reviews are the one Go card; the Turkish cards never reach it.
    expect(topic.steps.find((st) => st.kind === 'reviews')).toMatchObject({ count: 1, title: null })
    expect(tr.steps.find((st) => st.kind === 'reviews')).toMatchObject({ count: 2 })
    expect(topic.minutes).toBe(topic.steps.reduce((sum, st) => sum + st.minutes, 0))
    expect(today.minutes).toBe(topic.minutes)
    expect(today.due).toBe(1)
  })

  it('on Monday both plans are today, and the Turkish plan waits with the same cards', async () => {
    const { s, clock, turkish, go } = await twoPlans()
    const saturday = card((await s.api.getToday()).plans, turkish).due
    clock.at = MON
    const today = await s.api.getToday()
    expect(today.weekday).toBe(0)
    expect(card(today.plans, turkish)).toMatchObject({ today: true, due: saturday })
    expect(card(today.plans, go).today).toBe(true)
    expect(today.minutes).toBe(card(today.plans, turkish).minutes + card(today.plans, go).minutes)
    expect(today.due).toBe(3)
  })

  it('a plan whose session was completed today is done and leaves the sums; the other is unchanged', async () => {
    const { s, clock, turkish, go } = await twoPlans()
    clock.at = MON
    const before = await s.api.getToday()
    await s.api.setActivePlan({ id: turkish })
    const session = await s.api.startSession()
    const review = session.steps.find((st) => st.kind === 'reviews')
    const first = review?.kind === 'reviews' ? review.cards[0] : undefined
    if (!first) throw new Error('no review card')
    await s.api.submitReview({ submissionId: randomUUID(), cardId: first.cardId, outcome: { correct: true, hintsUsed: 0, attempts: 1 } })
    expect(await s.api.completeSession({ sessionId: session.id })).toEqual({ summarized: true })
    const after = await s.api.getToday()
    expect(card(after.plans, turkish).done).toBe(true)
    expect(card(after.plans, go)).toEqual(card(before.plans, go))
    expect(after.minutes).toBe(card(after.plans, go).minutes)
    expect(after.due).toBe(card(after.plans, go).due)
  })

  it('a session of new topics alone, with no evidence or mistakes, still marks its plan done today', async () => {
    const { s, clock, turkish, go } = await twoPlans()
    clock.at = MON
    await s.api.setActivePlan({ id: go })
    const session = await s.api.startSession()
    expect(await s.api.completeSession({ sessionId: session.id })).toEqual({ summarized: false })
    const today = await s.api.getToday()
    expect(card(today.plans, go).done).toBe(true)
    expect(card(today.plans, turkish).done).toBe(false)
  })

  it('Start on a card runs the session its preview showed (Review Focus 2)', async () => {
    const { s, turkish, go } = await twoPlans()
    const today = await s.api.getToday()
    for (const id of [go, turkish]) {
      await s.api.setActivePlan({ id })
      const session = await s.api.startSession()
      expect(session.steps.map(chipOf)).toEqual(card(today.plans, id).steps)
      expect(session.empty).toBe(card(today.plans, id).empty)
    }
  })

  it('is pure: no content, no audio prefetch, no AI call', async () => {
    const { s } = await twoPlans()
    const explanation = vi.spyOn(s.ctx.content, 'explanation')
    const prefetch = vi.spyOn(s.ctx.prefetch, 'add')
    const calls = s.llm.calls.length
    await s.api.getToday()
    expect(explanation).not.toHaveBeenCalled()
    expect(prefetch).not.toHaveBeenCalled()
    expect(s.llm.calls.length).toBe(calls)
  })

  it('reads the weekday in the learner’s time zone: 22:30 UTC on Saturday is Sunday in Istanbul', async () => {
    const { s, clock } = await twoPlans()
    expect(s.user.timeZone).toBe(TZ)
    clock.at = new Date('2026-11-14T22:30:00Z')
    expect((await s.api.getToday()).weekday).toBe(6)
  })

  it('follows the learner’s order; movePlan up puts a plan first', async () => {
    const { s, turkish, go } = await twoPlans()
    await s.api.movePlan({ id: go, direction: 'up' })
    expect((await s.api.getToday()).plans.map((p) => p.planId)).toEqual([go, turkish])
  })

  it('a plan with everything mastered is empty, has no steps and adds no minutes', async () => {
    const { s, clock, go, goGraph } = await twoPlans()
    clock.at = MON
    // The Go card is reviewed far ahead, and every Go topic is mastered on two days.
    for (const node of goGraph.nodes) {
      for (const days of [1, 2]) {
        const at = new Date(MON.getTime() - days * DAY_MS)
        await recordEvidence(s.db, { id: randomUUID(), userId: s.user.id, nodeId: node.id, source: 'task', correct: true, checked: true, sessionDay: localDayKey(at, TZ), at })
      }
    }
    await s.api.setActivePlan({ id: go })
    const session = await s.api.startSession()
    for (const st of session.steps) {
      if (st.kind !== 'reviews') continue
      for (const c of st.cards) await s.api.submitReview({ submissionId: randomUUID(), cardId: c.cardId, outcome: { correct: true, hintsUsed: 0, attempts: 1 } })
    }
    const today = await s.api.getToday()
    const topic = card(today.plans, go)
    expect(topic).toMatchObject({ empty: 'all_mastered', steps: [], minutes: 0, due: 0, next: null })
    expect(today.minutes).toBe(card(today.plans, today.plans[0]?.planId ?? '').minutes)
  })
})
