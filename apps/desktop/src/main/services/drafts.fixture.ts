// Test-only: the drafts fixture shared by the plan draft, later rung, topic session and consolidate tests.
import { readFileSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FakeLlm, type JsonRequest, type LlmPort, RepairSchema } from '@allemni/ai'
import type { AppEvent, DraftPlanInput, OnboardingInput, PlanDraftDTO } from '@allemni/contract'
import { type Db, getFirstUser, openDb } from '@allemni/db'
import { createAiRuntime } from '../ai/runtime'
import { createContext } from './context'
import { createServices } from './index'

export const NOW = new Date('2026-11-15T09:00:00Z')
export const onboarding: OnboardingInput = { displayName: 'Mahmoud', locale: 'en', timeZone: 'Europe/Istanbul', targetLevel: 'A2', deadline: null, minutesPerDay: 20 }

/** The e2e fixture's answers: a German and a Go `research`, a language and a topic rung, a critic that keeps everything. */
export const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../../../e2e/fixtures/fake-ai.json'), 'utf8')) as {
  json: { research: [Record<string, unknown>, Record<string, unknown>]; plan: [{ nodes: Record<string, unknown>[] }, { nodes: Record<string, unknown>[] }]; validate: [unknown] }
}
export const [GERMAN_SOURCES, GO_SOURCES] = FIXTURE.json.research
export const [LANGUAGE_RUNG, TOPIC_RUNG] = FIXTURE.json.plan
export const KEEP_ALL = FIXTURE.json.validate[0]

export const german: DraftPlanInput = {
  kind: 'language', language: 'de', start: { mode: 'new' }, targetLevel: 'B1', explanationLocale: 'en', nativeLanguage: 'ar', minutesPerDay: 20,
}
export const go: DraftPlanInput = { kind: 'topic', topic: 'Backend engineering with Go', depth: 'applied', explanationLocale: 'en', nativeLanguage: 'ar', minutesPerDay: 20 }
export const turkish: DraftPlanInput = {
  kind: 'language', language: 'tr', start: { mode: 'new' }, targetLevel: 'A1', explanationLocale: 'en', nativeLanguage: 'ar', minutesPerDay: 20,
}

export type Answer = (req: JsonRequest<unknown>, n: number) => unknown

/** Answers like the fixture, by kind of plan; `over` replaces a task's answer. `n` counts that task's calls from 1. */
export function fakeAi(o: { research?: Answer; plan?: Answer; repair?: Answer; validate?: Answer; costUsd?: number } = {}) {
  const counts = new Map<string, number>()
  const topic = (req: JsonRequest<unknown>) => req.system.includes('basics, core, applied and mastery')
  return new FakeLlm({
    json: (req) => {
      const task = req.task === 'plan' && req.schema === RepairSchema ? 'repair' : req.task
      const n = (counts.get(task) ?? 0) + 1
      counts.set(task, n)
      const own = (o as Record<string, Answer | undefined>)[task]
      if (own) return own(req, n)
      if (task === 'research') return topic(req) ? GO_SOURCES : GERMAN_SOURCES
      if (task === 'plan') return topic(req) ? TOPIC_RUNG : LANGUAGE_RUNG
      if (task === 'validate') return KEEP_ALL
      return 'unavailable'
    },
    ...(o.costUsd === undefined ? {} : { costUsd: () => o.costUsd ?? 0 }),
  })
}

export const callsOf = (llm: FakeLlm, task: string) => llm.calls.filter((c) => c.kind === 'json' && c.task === task).length

/** `port` wraps the fake: a delay or a gate goes there. `db` relaunches on an existing database. `clock` replaces the fixed NOW. */
export async function setup(o: { llm?: FakeLlm; port?: LlmPort; ai?: false; db?: Db; onboard?: boolean; clock?: () => Date } = {}) {
  const db = o.db ?? (await openDb({}))
  const events: AppEvent[] = []
  const clock = o.clock ?? (() => NOW)
  const llm = o.llm ?? fakeAi()
  const ai = await createAiRuntime({ db, clock, override: o.ai === false ? undefined : (o.port ?? llm) })
  const ctx = await createContext({ db, clock, ai, emit: (e) => events.push(e) })
  const workDir = await mkdtemp(join(tmpdir(), 'allemni-drafts-'))
  const services = createServices(ctx, {
    youtube: { ytDlp: () => null, tmpDir: workDir, channels: [] },
    setup: { binDir: join(workDir, 'bin'), fetch: async () => Promise.reject(new TypeError('offline')), matchJourney: async () => ({ nodes: 0, clips: 0, sentences: 0 }) },
    drafts: { clipsFor: async () => 0 },
  })
  if (o.onboard !== false) await services.api.completeOnboarding(onboarding)
  const user = await getFirstUser(db)
  if (!user) throw new Error('no learner')
  const draftEvents = (): PlanDraftDTO[] => events.flatMap((e) => (e.type === 'plan.draft' ? [e.draft] : []))
  /** Starts a draft and waits for it to settle. */
  async function write(input: DraftPlanInput) {
    const started = await services.api.draftPlan(input)
    await services.drafts.run(started.id)
    return services.api.getPlanDraft({ id: started.id })
  }
  /** Writes a draft, makes it a plan and opens it, so it is the active plan (making a plan alone no longer switches to it). */
  async function plan(input: DraftPlanInput) {
    const draft = await write(input)
    if (draft.status !== 'ready') throw new Error(`draft ${draft.id} is ${draft.status}`)
    const { plan: made } = await services.api.makePlanFromDraft({ draftId: draft.id })
    await services.api.setActivePlan({ id: made.id })
    return { ...made, active: true }
  }
  return { db, ctx, llm, events, draftEvents, user, write, plan, ...services }
}

/** Waits until `check` holds, or fails after `timeoutMs`. */
export async function until(check: () => boolean | Promise<boolean>, timeoutMs = 10_000): Promise<void> {
  const end = Date.now() + timeoutMs
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

