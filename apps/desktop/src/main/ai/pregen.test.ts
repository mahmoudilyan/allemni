import { type AppEvent, type OnboardingInput } from '@allemni/contract'
import { FakeLlm, type JsonRequest, type LlmPort, type LlmResult } from '@allemni/ai'
import { listGoals, openDb } from '@allemni/db'
import { describe, expect, it, vi } from 'vitest'
import { createApi, createContext, type ServiceContext } from '../services'
import * as fixture from '../services/drafts.fixture'
import { createPregen, MAX_PER_RUN } from './pregen'
import { createAiRuntime } from './runtime'

const NOW = new Date('2026-11-11T09:00:00Z')

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'en',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: null,
  minutesPerDay: 20,
}

const EXPLANATION = { text: 'This lesson shows how the sounds of Turkish map onto its letters, one sound per letter.' }
const PASS = { verdict: 'pass', issues: [] }

/** Answers like a model that passes everything, after `gate` opens. It ignores the abort signal, as a slow model would. */
function gatedLlm(): { llm: LlmPort; fake: FakeLlm; open(): void; firstCall: Promise<void>; entered(): number } {
  const fake = new FakeLlm({ json: (req) => (req.task === 'validate' ? PASS : req.schema.safeParse(EXPLANATION).success ? EXPLANATION : { exercises: [] }) })
  let open = () => {}
  const gate = new Promise<void>((resolve) => (open = resolve))
  let called = () => {}
  const firstCall = new Promise<void>((resolve) => (called = resolve))
  let entered = 0
  const llm: LlmPort = {
    async json<T>(req: JsonRequest<T>): Promise<LlmResult<T>> {
      entered += 1
      called()
      await gate
      return fake.json({ ...req, signal: undefined })
    },
    chat: (req) => fake.chat(req),
  }
  return { llm, fake, open, firstCall, entered: () => entered }
}

async function setup(llm?: LlmPort) {
  const db = await openDb({})
  const clock = () => NOW
  const events: AppEvent[] = []
  const ctx = await createContext({ db, clock, ai: await createAiRuntime({ db, clock, override: llm }), emit: (e) => events.push(e) })
  await createApi(ctx).completeOnboarding(onboarding)
  return { ctx, events }
}

async function contentRows(ctx: ServiceContext): Promise<{ node_id: string; kind: string }[]> {
  const { rows } = await ctx.db.$client.query<{ node_id: string; kind: string }>('select node_id, kind from generated_content order by node_id')
  return rows
}

/** A whole run reads the plan and stores up to MAX_PER_RUN rows on PGlite; under a loaded suite that takes longer than waitFor's 1 s default. */
const RUN_WAIT = { timeout: 15_000 }

const finished = (events: AppEvent[]) => events.some((e) => e.type === 'pregen.progress' && e.total > 0 && e.done === e.total)

describe('pregen', () => {
  it("stores validated explanations for tomorrow's new nodes and reports progress", async () => {
    const llm = new FakeLlm({ json: (req) => (req.task === 'validate' ? PASS : EXPLANATION) })
    const { ctx, events } = await setup(llm)
    const pregen = createPregen(ctx)
    pregen.kick()
    await vi.waitFor(() => expect(finished(events)).toBe(true), RUN_WAIT)
    await pregen.stop()

    const rows = await contentRows(ctx)
    const progress = events.filter((e) => e.type === 'pregen.progress')
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThanOrEqual(MAX_PER_RUN)
    expect(rows.every((r) => r.kind === 'explanation')).toBe(true)
    expect(progress.at(-1)).toEqual({ type: 'pregen.progress', done: rows.length, total: rows.length })

    const again = createPregen(ctx)
    const calls = llm.calls.length
    again.kick()
    await again.stop()
    expect(llm.calls).toHaveLength(calls)
  })

  it('stop() during a run → no generated_content rows from the aborted item', async () => {
    const { llm, open, firstCall } = gatedLlm()
    const { ctx } = await setup(llm)
    const pregen = createPregen(ctx)
    pregen.kick()
    await firstCall
    const stopped = pregen.stop()
    open()
    await stopped
    expect(await contentRows(ctx)).toEqual([])
    pregen.kick()
    await pregen.stop()
    expect(await contentRows(ctx)).toEqual([])
  })

  it("a second kick while running doesn't start a parallel run", async () => {
    const { llm, fake, open, firstCall, entered } = gatedLlm()
    const { ctx, events } = await setup(llm)
    const pregen = createPregen(ctx)
    pregen.kick()
    await firstCall
    pregen.kick()
    pregen.kick()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(entered()).toBe(1)
    open()
    await vi.waitFor(() => expect(finished(events)).toBe(true), RUN_WAIT)
    await pregen.stop()

    const rows = await contentRows(ctx)
    const generations = fake.calls.filter((c) => c.kind === 'json' && c.task === 'generate')
    expect(generations).toHaveLength(rows.length)
    expect(new Set(rows.map((r) => r.node_id)).size).toBe(rows.length)
  })

  it('without AI nothing runs', async () => {
    const { ctx, events } = await setup()
    const pregen = createPregen(ctx)
    pregen.kick()
    await pregen.stop()
    expect(await contentRows(ctx)).toEqual([])
    expect(events).toEqual([])
  })

  it('prepares tomorrow for every plan on tomorrow, with that plan’s graph; a plan off tomorrow gets nothing (Plan 14)', async () => {
    // Drafting answers like the e2e fixture; once the plans exist, content answers like a model that passes everything.
    let content = false
    const drafting = fixture.fakeAi()
    const generating = new FakeLlm({ json: (req) => (req.task === 'validate' ? PASS : req.schema.safeParse(EXPLANATION).success ? EXPLANATION : { exercises: [] }) })
    const port: LlmPort = {
      json: <T>(req: JsonRequest<T>) => (content ? generating : drafting).json(req),
      chat: (req) => drafting.chat(req),
    }
    // Sunday in Istanbul: tomorrow is Monday.
    const s = await fixture.setup({ port })
    const [turkish] = await listGoals(s.db, s.user.id)
    if (!turkish) throw new Error('no seed plan')
    const go = await s.plan(fixture.go)
    // The Turkish plan stays active but is on Tuesdays only; the Go plan is on Mondays only.
    await s.api.setActivePlan({ id: turkish.id })
    await s.api.updatePlan({ id: turkish.id, days: 2 })
    await s.api.updatePlan({ id: go.id, days: 1 })
    const goGraphId = (await listGoals(s.db, s.user.id)).find((g) => g.id === go.id)?.graphId
    content = true

    const pregen = createPregen(s.ctx)
    pregen.kick()
    await vi.waitFor(() => expect(finished(s.events)).toBe(true), RUN_WAIT)
    await pregen.stop()
    const { rows } = await s.ctx.db.$client.query<{ node_id: string; graph_id: string }>('select node_id, graph_id from generated_content')
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThanOrEqual(MAX_PER_RUN)
    expect(new Set(rows.map((r) => r.graph_id))).toEqual(new Set([goGraphId]))
    expect(rows.some((r) => r.node_id.startsWith('tr.'))).toBe(false)
  })
})
