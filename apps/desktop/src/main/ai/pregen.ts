import { createHash } from 'node:crypto'
import { generateExercises, generateExplanation, type LlmPort } from '@allemni/ai'
import { type Graph, type GraphNode, type Locale, onDay, weekdayOf } from '@allemni/core'
import { type ContentPayload, getContent, getFirstUser, listGoals, saveContent } from '@allemni/db'
import type { ExplanationPayload } from '../services/content'
import type { ServiceContext } from '../services/context'
import { snapshotOf } from '../services/learning'
import { toLocale } from '../services/practice'
import { planSession } from '../services/session'

export interface Pregen {
  /** Starts a run unless one is running or pre-generation was stopped. */
  kick(): void
  /** Aborts the run in flight and waits for it; nothing it was generating is stored. */
  stop(): Promise<void>
}

export const MAX_PER_RUN = 10
const EXERCISES_PER_NODE = 3
const DAY_MS = 86_400_000

/** One generation: produces the rows to store on `graphId`, possibly none. */
interface Job {
  graphId: string
  make(llm: LlmPort): Promise<{ kind: 'explanation' | 'exercise'; nodeId: string; payload: ContentPayload }[]>
}

/**
 * Generates tomorrow's explanations (new nodes) and exercises (practice nodes) of every plan on tomorrow in the background, one
 * at a time, so the next session never waits on the model. Only validated output is stored.
 */
export function createPregen(ctx: ServiceContext): Pregen {
  const controller = new AbortController()
  let running: Promise<void> | null = null

  /** One plan's generations for tomorrow; each stores its rows on that plan's graph. */
  async function jobs(locale: Locale, graph: Graph, graphId: string, plan: { newIds: string[]; practiceIds: string[] }): Promise<Job[]> {
    const nodes = new Map(graph.nodes.map((n) => [n.id, n]))
    const stored = async (node: GraphNode, kind: 'explanation' | 'exercise') =>
      (await getContent(ctx.db, { graphId, nodeIds: [node.id], locale, kind })).length

    const out: Job[] = []
    for (const node of plan.newIds.flatMap((id) => nodes.get(id) ?? [])) {
      if ((await stored(node, 'explanation')) > 0) continue
      out.push({
        graphId,
        async make(llm) {
          const r = await generateExplanation(llm, { node, locale, targetLanguage: graph.targetLanguage })
          if (!r.ok) return []
          const payload: ExplanationPayload = { id: `exp-${createHash('sha256').update(r.text).digest('hex').slice(0, 16)}`, text: r.text }
          return [{ kind: 'explanation', nodeId: node.id, payload: { ...payload } }]
        },
      })
    }
    for (const node of plan.practiceIds.flatMap((id) => nodes.get(id) ?? [])) {
      const missing = EXERCISES_PER_NODE - (await stored(node, 'exercise'))
      if (missing <= 0) continue
      const siblings = graph.nodes.filter((n) => n.level === node.level)
      out.push({
        graphId,
        make: async (llm) =>
          (await generateExercises(llm, { node, siblings, locale, count: missing })).map((payload) => ({ kind: 'exercise' as const, nodeId: node.id, payload })),
      })
    }
    return out
  }

  async function run(signal: AbortSignal): Promise<void> {
    const user = await getFirstUser(ctx.db)
    const base = ctx.ai.llm()
    if (!user || !base) return
    const llm = withSignal(base, signal)
    const now = ctx.clock()
    const tomorrow = new Date(now.getTime() + DAY_MS)
    const weekday = weekdayOf(tomorrow, user.timeZone)
    const locale = toLocale(user.explanationLocale)
    // Every plan on tomorrow, in the learner's order, shares the run's cap: later plans may wait for the next run.
    const todo: Job[] = []
    for (const goal of await listGoals(ctx.db, user.id)) {
      if (todo.length >= MAX_PER_RUN) break
      if (!onDay(goal.days, weekday)) continue
      const plan = await planSession(ctx, await snapshotOf(ctx, user, goal, tomorrow))
      const ids = (kind: 'new' | 'practice') => plan.steps.flatMap((s) => (s.kind === kind ? s.nodeIds : []))
      const { graphId, graph } = await ctx.graphOf(goal)
      todo.push(...(await jobs(locale, graph, graphId, { newIds: ids('new'), practiceIds: ids('practice') })))
    }
    todo.splice(MAX_PER_RUN)
    if (todo.length === 0) return

    ctx.emit({ type: 'pregen.progress', done: 0, total: todo.length })
    for (const [i, job] of todo.entries()) {
      if (signal.aborted) return
      const rows = await job.make(llm)
      // A model that ignores the abort may still answer; what it made after stop() is dropped.
      if (signal.aborted) return
      await saveContent(ctx.db, rows.map((r) => ({ ...r, graphId: job.graphId, locale: user.explanationLocale, now: ctx.clock() })))
      ctx.emit({ type: 'pregen.progress', done: i + 1, total: todo.length })
    }
  }

  return {
    kick() {
      if (running || controller.signal.aborted) return
      running = run(controller.signal)
        .catch((error: unknown) => console.error('[pregen] run failed', error))
        .finally(() => (running = null))
    },
    async stop() {
      controller.abort()
      await running
    },
  }
}

/** Every call the generators make carries the run's abort signal. */
function withSignal(llm: LlmPort, signal: AbortSignal): LlmPort {
  return {
    json: (req) => llm.json({ ...req, signal }),
    chat: (req) => llm.chat({ ...req, signal }),
  }
}
