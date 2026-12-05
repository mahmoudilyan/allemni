import type { LlmPort } from '@allemni/ai'
import { ApiError, type PlanDraftDTO } from '@allemni/contract'
import { coreReference, type Graph } from '@allemni/core'
import { type Db, getDocs, getDraft, getFirstUser, graphMeta, loadGraph, openDb, updateUser } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { callsOf, fakeAi, german, go, LANGUAGE_RUNG, NOW, setup, turkish, until } from './drafts.fixture'

async function rejection(p: Promise<unknown>): Promise<ApiError> {
  const error = await p.then(() => null, (e: unknown) => e)
  if (!(error instanceof ApiError)) throw new Error(`expected an ApiError, got ${String(error)}`)
  return error
}

/** A port that holds each `plan` call until released; `onPlan` runs as one starts. Aborting the call's signal ends it at once. */
function gated(inner: LlmPort, onPlan: (signal: AbortSignal | undefined) => void) {
  const seen: (AbortSignal | undefined)[] = []
  let release = () => {}
  const port: LlmPort = {
    async json(req) {
      if (req.task === 'plan') {
        seen.push(req.signal)
        onPlan(req.signal)
        await new Promise<void>((resolve) => {
          if (req.signal?.aborted) return resolve()
          release = resolve
          req.signal?.addEventListener('abort', () => resolve(), { once: true })
        })
      }
      return inner.json(req)
    },
    chat: (req) => inner.chat(req),
  }
  return { port, seen, release: () => release() }
}

describe('plan drafts', { timeout: 60_000 }, () => {
  it('writes a German plan: sources, graph, critic, clips, then makes it a plan that the one in progress stays ahead of', async () => {
    const llm = fakeAi({ costUsd: 0.01 })
    const { api, db, write, draftEvents } = await setup({ llm })
    const inProgress = (await api.getAppState()).activePlanId

    const draft = await write(german)
    expect(draft).toMatchObject({ status: 'ready', kind: 'language', language: 'de', code: 'DE', name: 'German for daily life', failure: null })
    expect(draft.counts).toEqual({ sources: 3, checked: 0, topics: 16, unverified: 2, clips: 0 })
    expect(draft.steps.map((s) => [s.id, s.status])).toEqual([['sources', 'done'], ['graph', 'done'], ['critic', 'done'], ['clips', 'done']])
    expect(draft.ladder.map((r) => [r.level, r.state, r.topics])).toEqual([['A1', 'now', 8], ['A2', 'next', 8], ['B1', 'unwritten', 0]])
    // One research, two rungs, two critics; each "cost" a cent.
    expect(draft.spentUsd).toBeCloseTo(0.05)
    // Lale writes German; Ahmet teaches only Turkish.
    expect(draft.guru.name).toBe('Lale')

    // plan.draft events: each step runs in order, and the last event is the ready draft.
    const order = draftEvents().flatMap((d) => d.steps.filter((s) => s.status === 'running').map((s) => s.id))
    expect([...new Set(order)]).toEqual(['sources', 'graph', 'critic', 'clips'])
    expect(draftEvents().at(-1)?.status).toBe('ready')

    expect((await api.listPlanDrafts()).map((d) => d.id)).toEqual([draft.id])
    const graphId = await graphIdOf(db, draft.id)
    const provenance = await graphMeta(db, graphId)
    expect(provenance).toMatchObject({ origin: 'generated', meta: { kind: 'language', code: 'DE', written: ['A1', 'A2'] } })
    expect(provenance?.meta?.critic).toHaveLength(2)
    expect((await loadGraph(db, graphId)).nodes.every((n) => !n.verified)).toBe(true)

    const { plan, next } = await api.makePlanFromDraft({ draftId: draft.id })
    expect(next).toBe('today')
    expect(plan).toMatchObject({ kind: 'language', language: 'de', origin: 'generated', code: 'DE', active: false, name: 'German for daily life', days: 127 })
    // A new plan never takes over: the Turkish plan is still in progress until the learner opens the new one.
    expect((await api.getAppState()).activePlanId).toBe(inProgress)
    await api.setActivePlan({ id: plan.id })
    const roadmap = await api.getRoadmap()
    expect(roadmap.levels.flatMap((l) => l.nodes)).toHaveLength(16)
    // The draft is gone once it is a plan.
    expect(await api.listPlanDrafts()).toEqual([])
    expect((await rejection(api.getPlanDraft({ id: draft.id }))).code).toBe('not_found')
  })

  it('writes a topic plan: basics and core, no clips, a GO plan whose ladder starts at basics', async () => {
    const { api, write, llm } = await setup()
    const draft = await write(go)
    expect(draft).toMatchObject({ status: 'ready', kind: 'topic', topic: 'Backend engineering with Go', code: 'GO' })
    expect(draft.steps.find((s) => s.id === 'clips')).toEqual({ id: 'clips', status: 'skipped', error: 'no_clips_for_topics' })
    expect(draft.counts).toMatchObject({ topics: 10, unverified: 2 })
    // Deniz writes topic plans explained in English.
    expect(draft.guru.name).toBe('Deniz')
    const rungs = llm.calls.filter((c) => c.kind === 'json' && c.task === 'plan')
    expect(rungs.map((c) => (c.kind === 'json' ? /Write level (\w+)/.exec(c.system)?.[1] : null))).toEqual(['basics', 'core'])

    const { plan } = await api.makePlanFromDraft({ draftId: draft.id, name: 'Go' })
    expect(plan).toMatchObject({ kind: 'topic', code: 'GO', name: 'Go', topic: 'Backend engineering with Go', language: null })
    expect(plan.ladder.map((r) => [r.level, r.state])).toEqual([['basics', 'now'], ['core', 'next'], ['applied', 'unwritten']])
    expect(plan.ladder.every((r) => r.level !== 'mastery')).toBe(true)
  })

  it('a draft with "Test me" makes the plan active for placement; days come from the draft (Plan 14)', async () => {
    const { api, write } = await setup()
    const inProgress = (await api.getAppState()).activePlanId
    const weekdays = await write({ ...go, days: 31 })
    const { plan: topic } = await api.makePlanFromDraft({ draftId: weekdays.id })
    expect(topic).toMatchObject({ active: false, days: 31 })
    expect((await api.getAppState()).activePlanId).toBe(inProgress)

    const tested = await write({ kind: 'language', language: 'de', start: { mode: 'test' }, targetLevel: 'B1', explanationLocale: 'en', nativeLanguage: 'ar', minutesPerDay: 20 })
    const { plan, next } = await api.makePlanFromDraft({ draftId: tested.id })
    expect(next).toBe('placement')
    expect(plan).toMatchObject({ active: true, days: 127 })
    expect((await api.getAppState()).activePlanId).toBe(plan.id)
  })

  it("making a plan from a draft writes the new plan's scope and recent; the plan in progress keeps its documents byte for byte (Plan 14)", async () => {
    const { api, db, user, write } = await setup()
    const inProgress = (await api.getAppState()).activePlanId ?? ''
    const docsOf = async (goalId: string) => (await getDocs(db, user.id, [goalId])).map((d) => [d.kind, d.body]).sort()
    // Opening the plan writes its documents.
    await api.setActivePlan({ id: inProgress })
    const before = await docsOf(inProgress)
    expect(before.map(([kind]) => kind)).toEqual(['recent', 'scope'])
    const { plan } = await api.makePlanFromDraft({ draftId: (await write(go)).id })
    expect((await api.getAppState()).activePlanId).toBe(inProgress)
    expect(await docsOf(inProgress)).toEqual(before)
    expect((await docsOf(plan.id)).map(([kind]) => kind)).toEqual(['recent', 'scope'])
  })

  describe('the Turkish reference (Review Focus 3)', () => {
    /** An A1 rung that covers every core topic of the bundled course except the ids left out. */
    const turkishRung = (seed: Graph, leaveOut: string[]) => ({
      nodes: coreReference(seed, 'A1')
        .filter((r) => !leaveOut.includes(r.id))
        .map((r) => draftNode(r.id, r.title)),
    })

    it('fails with missing_core when a core topic is still missing after one repair', async () => {
      let missing = ''
      let seedGraph: Graph | null = null
      const llm = fakeAi({
        plan: () => turkishRung(seedGraph as Graph, [missing]),
        repair: () => ({ nodes: [draftNode(null, 'Something else')] }),
      })
      const { ctx, write } = await setup({ llm })
      seedGraph = (await ctx.seed()).graph
      const reference = coreReference(seedGraph, 'A1')
      expect(reference).toHaveLength(31)
      missing = reference[3]?.id ?? ''

      const draft = await write(turkish)
      expect(draft).toMatchObject({ status: 'failed', failure: 'missing_core', missingCore: [reference[3]?.title] })
      expect(draft.steps.find((s) => s.id === 'critic')).toMatchObject({ status: 'failed', error: 'missing_core' })
      expect(draft.steps.find((s) => s.id === 'clips')?.status).toBe('pending')
      // Write, critic, repair, critic again: no further repair.
      expect(callsOf(llm, 'plan')).toBe(2)
      expect(callsOf(llm, 'validate')).toBe(2)
    })

    it('passes once the repair covers it, reusing the seed ids', async () => {
      let seedGraph: Graph | null = null
      let missingId = ''
      const llm = fakeAi({
        plan: () => turkishRung(seedGraph as Graph, [missingId]),
        repair: () => ({ nodes: [draftNode(missingId, 'The repaired topic')] }),
      })
      const { ctx, db, write } = await setup({ llm })
      seedGraph = (await ctx.seed()).graph
      const reference = coreReference(seedGraph, 'A1')
      missingId = reference[3]?.id ?? ''

      const draft = await write(turkish)
      expect(draft).toMatchObject({ status: 'ready', failure: null, missingCore: [] })
      const ids = (await loadGraph(db, await graphIdOf(db, draft.id))).nodes.map((n) => n.id)
      expect(ids).toEqual(expect.arrayContaining(reference.map((r) => r.id)))
      // The seed is never touched.
      expect((await ctx.seed()).graph.nodes).toHaveLength(seedGraph.nodes.length)
    })
  })

  describe('cost, budget, cancel and resume (Review Focus 4)', () => {
    it('estimatePlan makes no AI call; a budget just under its high end refuses the draft with no call', async () => {
      const { api, db, user, llm } = await setup()
      const estimate = await api.estimatePlan(german)
      expect(estimate).toMatchObject({ rungs: ['A1', 'A2'], ai: 'ready', fallback: null, fits: true, dailyBudgetUsd: 1 })
      expect(estimate.usd.low).toBeGreaterThan(0)
      expect(estimate.usd.high).toBeGreaterThan(estimate.usd.low)
      expect((await api.estimatePlan(turkish)).fallback).toBe('seed')
      expect(llm.calls).toHaveLength(0)

      await updateUser(db, user.id, { dailyBudgetUsd: estimate.usd.high - 0.001 })
      const error = await rejection(api.draftPlan(german))
      expect(error).toMatchObject({ code: 'invalid_input', message: 'over_budget' })
      expect(llm.calls).toHaveLength(0)
      expect(await api.listPlanDrafts()).toEqual([])
    })

    it('a budget refusal mid-way fails that step; Continue picks up there without paying for research again', async () => {
      const llm = fakeAi({ plan: (req, n) => (n === 2 ? 'budget_exceeded' : LANGUAGE_RUNG) })
      const { api, write } = await setup({ llm })
      const failed = await write(german)
      expect(failed).toMatchObject({ status: 'failed', failure: 'budget' })
      expect(failed.steps.map((s) => [s.id, s.status, s.error ?? null])).toEqual([
        ['sources', 'done', null], ['graph', 'failed', 'budget'], ['critic', 'pending', null], ['clips', 'pending', null],
      ])
      expect(failed.counts.topics).toBe(8)

      await api.rewritePlanDraft({ id: failed.id })
      await settled(api, failed.id)
      const done = await api.getPlanDraft({ id: failed.id })
      expect(done).toMatchObject({ status: 'ready', failure: null })
      expect(done.counts.topics).toBe(16)
      expect(callsOf(llm, 'research')).toBe(1)
      expect(callsOf(llm, 'plan')).toBe(3)
    })

    it('cancelPlanDraft aborts the call in flight, and no later call is made', async () => {
      const llm = fakeAi()
      const gate = gated(llm, () => {})
      const { api, draftEvents } = await setup({ llm, port: gate.port })
      const started = await api.draftPlan(german)
      await until(() => gate.seen.length === 1)

      const cancelled = await api.cancelPlanDraft({ id: started.id })
      expect(gate.seen[0]?.aborted).toBe(true)
      expect(cancelled).toMatchObject({ status: 'cancelled', failure: 'cancelled' })
      expect(cancelled.steps.find((s) => s.id === 'graph')).toMatchObject({ status: 'failed', error: 'cancelled' })
      const calls = llm.calls.length
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(llm.calls.length).toBe(calls)
      expect(draftEvents().at(-1)?.status).toBe('cancelled')
      // Cancelled drafts are not listed.
      expect(await api.listPlanDrafts()).toEqual([])
    })

    it('quitting after sources and relaunching resumes at graph, without a second research call', async () => {
      const db = await openDb({})
      const first = fakeAi()
      let stop = () => {}
      const gate = gated(first, () => stop())
      const before = await setup({ db, llm: first, port: gate.port })
      stop = () => before.drafts.stop()
      const started = await before.api.draftPlan(german)
      await before.drafts.run(started.id)
      const paused = await before.api.getPlanDraft({ id: started.id })
      expect(paused.status).toBe('writing')
      expect(paused.steps.map((s) => s.status)).toEqual(['done', 'pending', 'pending', 'pending'])

      const second = fakeAi()
      const after = await setup({ db, llm: second, onboard: false })
      await after.drafts.resume()
      const done = await after.api.getPlanDraft({ id: started.id })
      expect(done).toMatchObject({ status: 'ready' })
      expect(callsOf(second, 'research')).toBe(0)
      expect(callsOf(second, 'plan')).toBe(2)
    })
  })

  it('resuming after a quit when what is left no longer fits today’s budget fails that step with budget and makes no call', async () => {
    const db = await openDb({})
    const first = fakeAi()
    let stop = () => {}
    const gate = gated(first, () => stop())
    const before = await setup({ db, llm: first, port: gate.port })
    stop = () => before.drafts.stop()
    const started = await before.api.draftPlan(german)
    await before.drafts.run(started.id)
    expect((await before.api.getPlanDraft({ id: started.id })).steps.map((s) => s.status)).toEqual(['done', 'pending', 'pending', 'pending'])

    // Two German rungs with their critics cost more than $0.10 at the high end.
    await updateUser(db, before.user.id, { dailyBudgetUsd: 0.1 })
    const second = fakeAi()
    const after = await setup({ db, llm: second, onboard: false })
    await after.drafts.resume()
    const stopped = await after.api.getPlanDraft({ id: started.id })
    expect(stopped).toMatchObject({ status: 'failed', failure: 'budget' })
    expect(stopped.steps.map((s) => [s.id, s.status, s.error ?? null])).toEqual([
      ['sources', 'done', null], ['graph', 'failed', 'budget'], ['critic', 'pending', null], ['clips', 'pending', null],
    ])
    expect(second.calls).toHaveLength(0)
    // Continue refuses too, until the budget allows it.
    expect(await rejection(after.api.rewritePlanDraft({ id: started.id }))).toMatchObject({ code: 'invalid_input', message: 'over_budget' })
    expect(second.calls).toHaveLength(0)
  })

  it('a step that fails keeps the call’s detail on the stored draft, not in what the window or phone reads', async () => {
    const llm = fakeAi({ validate: () => ({ nodes: 'not a list' }) })
    const { db, user, write } = await setup({ llm })
    const failed = await write(german)
    expect(failed).toMatchObject({ status: 'failed', failure: 'invalid_output' })
    expect(JSON.stringify(failed)).not.toContain('not a list')
    expect(failed.steps.find((s) => s.id === 'critic')).not.toHaveProperty('detail')
    const row = await getDraft(db, user.id, failed.id)
    const critic = row?.steps.find((s) => s.id === 'critic')
    expect(critic).toMatchObject({ status: 'failed', error: 'invalid_output', detail: expect.stringMatching(/nodes/) })
    expect(critic?.detail?.length).toBeLessThanOrEqual(500)
  })

  it('on launch, drafts never made into a plan go after 7 days and cancelled ones after a day, with their graphs', async () => {
    const db = await openDb({})
    const s = await setup({ db })
    const ready = await s.write(german)
    const readyGraph = await graphIdOf(db, ready.id)
    const cancelled = await s.api.draftPlan(go)
    await s.api.cancelPlanDraft({ id: cancelled.id })

    const later = (days: number) => setup({ db, onboard: false, clock: () => new Date(NOW.getTime() + days * 86_400_000 + 60_000) })
    const dayAfter = await later(1)
    await dayAfter.drafts.resume()
    expect(await getDraft(db, s.user.id, cancelled.id)).toBeNull()
    expect(await getDraft(db, s.user.id, ready.id)).not.toBeNull()
    const sixDays = await later(6)
    await sixDays.drafts.resume()
    expect(await getDraft(db, s.user.id, ready.id)).not.toBeNull()
    const weekAfter = await later(7)
    await weekAfter.drafts.resume()
    expect(await getDraft(db, s.user.id, ready.id)).toBeNull()
    expect(await graphMeta(db, readyGraph)).toBeNull()
  })

  it('"Write it again" keeps the sources, writes a fresh graph and deletes the old one', async () => {
    const { api, db, write, llm } = await setup()
    const draft = await write(german)
    const oldGraph = await graphIdOf(db, draft.id)

    await api.rewritePlanDraft({ id: draft.id })
    await settled(api, draft.id)
    const again = await api.getPlanDraft({ id: draft.id })
    expect(again).toMatchObject({ status: 'ready', name: 'German for daily life' })
    expect(again.counts.sources).toBe(3)
    const newGraph = await graphIdOf(db, draft.id)
    expect(newGraph).not.toBe(oldGraph)
    expect(await graphMeta(db, oldGraph)).toBeNull()
    expect(callsOf(llm, 'research')).toBe(1)
    expect(callsOf(llm, 'plan')).toBe(4)
  })

  it('discard deletes the draft and its graph; the seed stays', async () => {
    const { api, ctx, db, write } = await setup()
    const seedNodes = (await ctx.seed()).graph.nodes.length
    const draft = await write(german)
    const graphId = await graphIdOf(db, draft.id)
    await api.discardPlanDraft({ id: draft.id })
    expect((await rejection(api.getPlanDraft({ id: draft.id }))).code).toBe('not_found')
    expect(await graphMeta(db, graphId)).toBeNull()
    expect((await loadGraph(db, (await ctx.seed()).graphId)).nodes).toHaveLength(seedNodes)
  })

  it('a draft that is not ready cannot be made a plan', async () => {
    const llm = fakeAi({ plan: () => 'invalid_output' })
    const { api, write } = await setup({ llm })
    const failed = await write(german)
    expect(failed).toMatchObject({ status: 'failed', failure: 'invalid_output' })
    expect(await rejection(api.makePlanFromDraft({ draftId: failed.id }))).toMatchObject({ code: 'invalid_input', message: 'not_ready' })
  })

  it('without AI, draftPlan says not_configured and the built-in Turkish course still works (Review Focus 5)', async () => {
    const { api } = await setup({ ai: false })
    expect(await rejection(api.draftPlan(german))).toMatchObject({ code: 'invalid_input', message: 'not_configured' })
    expect((await api.estimatePlan(turkish)).ai).toBe('not_configured')
    const { plan } = await api.createPlan({ language: 'tr', explanationLocale: 'en', nativeLanguage: 'ar', targetLevel: 'A2', minutesPerDay: 20, start: { mode: 'new' }, materials: { native: false, clips: false } })
    expect(plan).toMatchObject({ kind: 'language', origin: 'seed', code: 'TR' })
  })
})

/** A Turkish draft topic; `reuseId` makes it cover that core topic of the bundled course. */
function draftNode(reuseId: string | null, title: string) {
  const type = reuseId ? (reuseId.split('.')[2] ?? 'grammar') : 'grammar'
  const slug = reuseId ? (reuseId.split('.')[3] ?? 'x') : 'something-else'
  return {
    slug, type, knowledgeType: 'concept', title: { en: title, local: null }, description: { en: `About ${title}`, local: null },
    examples: [{ target: 'Merhaba', gloss: 'hello' }], items: [], prerequisites: [], canDo: [], tasks: [], sourceIds: ['s1'], reuseId,
  }
}

async function graphIdOf(db: Db, draftId: string): Promise<string> {
  const user = await getFirstUser(db)
  const row = user && (await getDraft(db, user.id, draftId))
  if (!row?.graphId) throw new Error(`draft ${draftId} has no graph`)
  return row.graphId
}

/** Waits for the draft's queued run (Continue and Write it again start one in the background). */
async function settled(api: { getPlanDraft: (i: { id: string }) => Promise<PlanDraftDTO> }, id: string): Promise<void> {
  await until(async () => (await api.getPlanDraft({ id })).status !== 'writing')
}

describe('later rungs', { timeout: 60_000 }, () => {
  it('writeNextRung appends B1 to the plan’s own graph: A1 and A2 ids unchanged, the roadmap shows B1, no research', async () => {
    const llm = fakeAi()
    const gate = gated(llm, () => {})
    const s = await setup({ llm, port: gate.port })
    const started = await s.api.draftPlan(german)
    await until(() => gate.seen.length === 1)
    gate.release()
    await until(() => gate.seen.length === 2)
    gate.release()
    await settled(s.api, started.id)
    const { plan } = await s.api.makePlanFromDraft({ draftId: started.id })
    await s.api.setActivePlan({ id: plan.id })
    const graphId = (await s.ctx.graph()).graphId
    const before = (await loadGraph(s.db, graphId)).nodes.map((n) => n.id)

    const plans = await s.api.writeNextRung({ id: plan.id })
    await until(() => gate.seen.length === 3)
    // While it is written: B1 is unwritten on the ladder, the plan's draft shows the progress, and a second ask is busy.
    expect(plans.find((p) => p.id === plan.id)?.ladder.at(-1)).toMatchObject({ level: 'B1', state: 'unwritten' })
    const [rung] = await s.api.listPlanDrafts({ planId: plan.id })
    expect(rung).toMatchObject({ planId: plan.id, status: 'writing', kind: 'language', ladder: expect.any(Array) })
    expect(rung?.steps.map((st) => st.id)).toEqual(['graph', 'critic', 'clips'])
    expect(await s.api.listPlanDrafts()).toEqual([])
    expect(await rejection(s.api.writeNextRung({ id: plan.id }))).toMatchObject({ code: 'invalid_input', message: 'busy' })
    gate.release()
    await until(async () => ((await graphMeta(s.db, graphId))?.meta?.written ?? []).includes('B1'))

    expect((await graphMeta(s.db, graphId))?.meta).toMatchObject({ written: ['A1', 'A2', 'B1'] })
    expect((await graphMeta(s.db, graphId))?.meta?.critic.map((r) => r.level)).toEqual(['A1', 'A2', 'B1'])
    const after = (await loadGraph(s.db, graphId)).nodes
    expect(after.map((n) => n.id).slice(0, before.length)).toEqual(before)
    expect(after.filter((n) => n.level === 'B1')).toHaveLength(8)
    expect(after.every((n) => n.id.startsWith('de.'))).toBe(true)
    expect((await s.ctx.graph()).graphId).toBe(graphId)
    const roadmap = await s.api.getRoadmap()
    expect(roadmap.levels.find((l) => l.level === 'B1')?.nodes).toHaveLength(8)
    expect((await s.api.listPlans()).find((p) => p.id === plan.id)?.ladder.at(-1)).toMatchObject({ level: 'B1', state: 'next', topics: 8 })
    expect(callsOf(llm, 'research')).toBe(1)
    expect(callsOf(llm, 'plan')).toBe(3)
    // The rung draft and its graph row are gone; the plan's graph stays.
    expect(await s.api.listPlanDrafts({ planId: plan.id })).toEqual([])
    expect(s.events.some((e) => e.type === 'data.changed' && e.scope === 'progress')).toBe(true)

    expect(await rejection(s.api.writeNextRung({ id: plan.id }))).toMatchObject({ code: 'invalid_input', message: 'all_written' })
  })

  it('a topic plan’s next stage keeps its topics’ prefix', async () => {
    const s = await setup()
    const plan = await s.plan(go)
    const prefix = (await s.ctx.graph()).graph.nodes[0]?.id.split('.')[0]
    await s.api.writeNextRung({ id: plan.id })
    await until(async () => (await s.api.listPlans()).find((p) => p.id === plan.id)?.ladder.find((r) => r.level === 'applied')?.state === 'next')
    const applied = (await s.ctx.graph()).graph.nodes.filter((n) => n.level === 'applied')
    expect(applied).toHaveLength(5)
    expect(applied.every((n) => n.id.startsWith(`${prefix}.applied.`))).toBe(true)
    expect(await rejection(s.api.writeNextRung({ id: plan.id }))).toMatchObject({ message: 'all_written' })
  })

  it('raising a generated plan’s target leaves the new rungs unwritten; nothing is written by that', async () => {
    const s = await setup()
    const plan = await s.plan(german)
    const plans = await s.api.updatePlan({ id: plan.id, targetLevel: 'C1' })
    expect(plans.find((p) => p.id === plan.id)?.ladder.map((r) => [r.level, r.state])).toEqual([
      ['A1', 'now'], ['A2', 'next'], ['B1', 'unwritten'], ['B2', 'unwritten'], ['C1', 'unwritten'],
    ])
    expect(await s.api.listPlanDrafts({ planId: plan.id })).toEqual([])
    expect(callsOf(s.llm, 'plan')).toBe(2)
  })

  it('refuses a seed plan (seed_plan) and a rung over today’s budget (over_budget)', async () => {
    const s = await setup()
    const [turkishPlan] = await s.api.listPlans()
    expect(await rejection(s.api.writeNextRung({ id: turkishPlan?.id ?? '' }))).toMatchObject({ code: 'invalid_input', message: 'seed_plan' })
    const plan = await s.plan(german)
    await updateUser(s.db, s.user.id, { dailyBudgetUsd: 0.0001 })
    expect(await rejection(s.api.writeNextRung({ id: plan.id }))).toMatchObject({ code: 'invalid_input', message: 'over_budget' })
  })
})
