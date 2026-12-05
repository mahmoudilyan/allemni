import {
  ApiError, canTeach, type DraftPlanInput, type DraftPlanInputParsed, type PlanDraftDTO, type PlanDraftFailure, type PlanEstimateDTO, type PlanLanguage,
  type AllemniApi,
} from '@allemni/contract'
import {
  criticRung, estimatePlan as estimateCost, findSources, type LlmErrorCode, type LlmPort, type PlanBrief, repairRung, type StepResult, writeRung,
} from '@allemni/ai'
import {
  AHMET, type CefrLevel, coreReference, deriveLearnerState, EVERY_DAY, firstRungs, type Graph, type GraphNode, ladderOf, levelsFor, prefixQuery, PRESET_GURUS, type Stage,
  topicPrefix,
} from '@allemni/core'
import {
  addDraftSpend, appendNodes, createDraft, createGoal, type CriticReport, deleteDraft, deleteGraphIfUnused, type DraftStep, type DraftStepId, findGraph,
  getDraft, getFirstUser, getGuru, type GoalRow, type GraphMeta, graphMeta, type GuruWithSkills, importGraph, listDrafts, listEvidence, listGoals, loadGraph,
  nodeIdsWithCards, type PlanDraftRow, saveDraftSteps, setActiveGoal, textSearch, updateDraft, type UserRow,
} from '@allemni/db'
import { consolidate } from './consolidate'
import type { ServiceContext } from './context'
import { checkTeaches, resolveGuru, toGuruRef } from './gurus'
import { createSerialQueue, runSteps, type SerialQueue, type StepTools } from './jobs'
import { nodePhrases } from './journey'
import { assumeKnownLevel, listPlans, type PlanSetupStart } from './plans'
import { toLocale } from './practice'
import { endOfLocalDay, requireUser, userApi } from './user'

type DraftsApi = Pick<
  AllemniApi,
  'estimatePlan' | 'draftPlan' | 'listPlanDrafts' | 'getPlanDraft' | 'cancelPlanDraft' | 'rewritePlanDraft' | 'discardPlanDraft' | 'makePlanFromDraft' | 'writeNextRung'
>

/** How many of a language plan's topics have at least one clip in the learner's indexed captions. */
export type ClipsFor = (a: { userId: string; language: string; nodes: GraphNode[] }) => Promise<number>

export interface DraftsDeps {
  /** Drafts are written one at a time; tests pass their own. */
  queue?: SerialQueue
  clipsFor: ClipsFor
  /** A made language plan sets up its materials as `createPlan`'s do. */
  setup?: PlanSetupStart
  /** Runs after a language plan's graph grows by a rung, so its clips are matched to the new topics. */
  journey?: () => void
}

export interface PlanDrafts {
  api: DraftsApi
  /** Runs the draft's unfinished steps; asking for a draft already queued joins it. */
  run(draftId: string): Promise<void>
  /** On launch: an interrupted draft continues from its unfinished step; old unused drafts are deleted. */
  resume(): Promise<void>
  /** On quit: aborts the call in flight and starts no further step; the step runs again on the next launch. */
  stop(): void
  /** Starts writing `level` of a made plan; refuses as `writeNextRung` does. The run goes on in the background. */
  write(goalId: string, level: string): Promise<PlanDraftDTO>
  /**
   * The automatic rule, run by `consolidate`: writes the next rung of a generated plan once 70% of its last written
   * rung is mastered, when AI is ready and the rung fits today's budget. Otherwise nothing, quietly; tried again next time.
   */
  writeIfDue(goalId: string): Promise<void>
}

type Input = DraftPlanInputParsed

const DAY_MS = 86_400_000
/** Drafts never made into a plan are deleted after this long; cancelled ones after a day. */
const UNUSED_MS = 7 * DAY_MS
const CANCELLED_MS = DAY_MS

/** Why a running draft's controller aborted. */
const CANCEL = 'cancel'
const QUIT = 'quit'

const FAILURE_FOR: Partial<Record<LlmErrorCode, PlanDraftFailure>> = {
  budget_exceeded: 'budget',
  not_configured: 'not_configured',
  invalid_output: 'invalid_output',
  unavailable: 'unavailable',
}
/** How much of a failed call's detail a draft step keeps. */
const DETAIL_CAP = 500

const FAILURES: readonly PlanDraftFailure[] = ['missing_core', 'budget', 'not_configured', 'invalid_output', 'unavailable', 'cancelled', 'failed']

/** The share of the last written rung to master before the next one is written by itself. */
export const NEXT_RUNG_AT = 0.7

const unfinished = (steps: readonly DraftStep[]) => steps.some((s) => s.status === 'pending' || s.status === 'running')

/** A later rung of a made plan reuses the plan's sources: no research. */
function rungSteps(kind: Input['kind']): DraftStep[] {
  return initialSteps(kind).filter((s) => s.id !== 'sources')
}

function initialSteps(kind: Input['kind']): DraftStep[] {
  return [
    { id: 'sources', status: 'pending' },
    { id: 'graph', status: 'pending' },
    { id: 'critic', status: 'pending' },
    kind === 'topic' ? { id: 'clips', status: 'skipped', error: 'no_clips_for_topics' } : { id: 'clips', status: 'pending' },
  ]
}

/** The boundary fills `web` in; a direct caller that leaves it out gets the web too. */
function normalized(i: DraftPlanInput): Input {
  return { ...i, web: i.web ?? true } as Input
}

const targetOf = (i: Input): string => (i.kind === 'language' ? i.targetLevel : i.depth)
const startOf = (i: Input): string | null => (i.kind === 'language' && i.start.mode === 'known' ? i.start.level : null)
const rungsOf = (i: Input): string[] => firstRungs(i.kind, startOf(i), targetOf(i))
const languageOf = (i: Input): string | null => (i.kind === 'language' ? i.language : null)
const topicOf = (i: Input): string | null => (i.kind === 'topic' ? i.topic : null)

/** The topic a learner's indexed captions have a clip for: any of its phrases found in a ready YouTube source of the language. */
export function clipTopics(ctx: Pick<ServiceContext, 'db'>): ClipsFor {
  return async ({ userId, language, nodes }) => {
    let found = 0
    for (const node of nodes) {
      for (const phrase of nodePhrases(node)) {
        let tsquery: string
        try {
          tsquery = prefixQuery(phrase)
        } catch {
          continue
        }
        const hits = await textSearch(ctx.db, { userId, scope: { goalId: null, language }, tsquery, kinds: ['youtube'], limit: 1 })
        if (hits.length > 0) {
          found++
          break
        }
      }
    }
    return found
  }
}

/** The Guru's method skill, which shapes how the plan is written. */
function methodOf(guru: GuruWithSkills): string {
  return guru.skills.find((s) => s.kind === 'method')?.skillId ?? 'cefr-method'
}

function briefOf(input: Input, guru: GuruWithSkills): PlanBrief {
  return {
    kind: input.kind,
    language: languageOf(input),
    topic: topicOf(input),
    learner: { purpose: input.purpose ?? null, interests: input.interests ?? [], nativeLanguage: input.nativeLanguage },
    guru: { name: guru.name, role: guru.role, method: methodOf(guru) },
    locale: input.explanationLocale,
  }
}

/** A made plan as a draft's input, for writing its later rungs: no web, since the plan's sources are reused. */
function planInput(goal: GoalRow, user: UserRow, graph: Graph): Input {
  const common = {
    explanationLocale: toLocale(user.explanationLocale),
    nativeLanguage: (goal.nativeLanguage ?? 'en') as Input['nativeLanguage'],
    purpose: (goal.purpose ?? undefined) as Input['purpose'],
    interests: goal.interests as Input['interests'],
    minutesPerDay: goal.minutesPerDay,
    web: false,
  }
  if (goal.kind === 'topic') return { kind: 'topic', topic: goal.topic ?? graph.subject, depth: goal.targetLevel as Stage, ...common }
  const start = goal.startMode === 'known' && goal.startLevel ? { mode: 'known' as const, level: goal.startLevel as CefrLevel } : { mode: goal.startMode === 'test' ? 'test' as const : 'new' as const }
  return { kind: 'language', language: (graph.targetLanguage ?? '') as PlanLanguage, start, targetLevel: goal.targetLevel as CefrLevel, ...common }
}

/** The plan's next rung to write: the level after its last written one, up to the target; null when all are written. */
export function nextRungOf(graph: Pick<Graph, 'levels'>, written: readonly string[], target: string): string | null {
  const top = graph.levels.indexOf(target)
  const last = Math.max(-1, ...written.map((l) => graph.levels.indexOf(l)))
  const next = last + 1
  return next <= top ? (graph.levels[next] ?? null) : null
}

export function createPlanDrafts(ctx: ServiceContext, deps: DraftsDeps): PlanDrafts {
  const queue = deps.queue ?? createSerialQueue({ label: 'drafts' })
  const setup = deps.setup ?? { start: async () => undefined }
  /** One per running draft; every AI call of the draft gets its signal. */
  const controllers = new Map<string, AbortController>()
  const running = new Map<string, Promise<void>>()

  const seed = () => ctx.seed()

  async function own(id: string): Promise<{ user: UserRow; row: PlanDraftRow }> {
    const user = await requireUser(ctx)
    const row = await getDraft(ctx.db, user.id, id)
    if (!row) throw new ApiError('not_found', `Plan draft ${id} not found`)
    return { user, row }
  }

  /** Turkish drafts are checked against the bundled course and reuse its ids. */
  async function isSeedLanguage(input: Input): Promise<boolean> {
    return input.kind === 'language' && input.language === (await seed()).graph.targetLanguage
  }

  async function estimateFor(input: Input): Promise<PlanEstimateDTO> {
    const rungs = rungsOf(input)
    const cost = estimateCost({ kind: input.kind, rungs: rungs.length, web: input.web })
    const status = await ctx.ai.status()
    const remainingUsd = Math.max(0, status.dailyBudgetUsd - status.spentTodayUsd)
    return {
      ...cost,
      rungs,
      remainingUsd,
      dailyBudgetUsd: status.dailyBudgetUsd,
      fits: cost.usd.high <= remainingUsd,
      ai: status.state,
      fallback: (await isSeedLanguage(input)) ? 'seed' : null,
    }
  }

  /** The high end of what is left to run: research only while sources are pending, and each rung still to write or check. */
  async function leftFits(row: PlanDraftRow, steps: readonly DraftStep[]): Promise<boolean> {
    const input = row.input as Input
    const pending = (id: DraftStepId) => steps.find((s) => s.id === id)?.status === 'pending'
    const written = row.graphId ? ((await graphMeta(ctx.db, row.graphId))?.meta?.written ?? []) : []
    const rungs = pending('graph') ? row.levels.filter((l) => !written.includes(l)).length : pending('critic') ? row.levels.length : 0
    const high = pending('sources')
      ? estimateCost({ kind: input.kind, rungs: row.levels.length, web: input.web }).usd.high
      : estimateCost({ kind: input.kind, rungs, web: false }).usd.high - estimateCost({ kind: input.kind, rungs: 0, web: false }).usd.high
    const status = await ctx.ai.status()
    return high <= Math.max(0, status.dailyBudgetUsd - status.spentTodayUsd)
  }

  /** The draft's Guru: the one asked for, else the first preset who can teach the plan (Ahmet for Turkish, Lale for another language, a topic Guru explaining in the plan's language). */
  async function guruFor(user: UserRow, input: Input): Promise<GuruWithSkills> {
    const plan = { kind: input.kind, language: languageOf(input), explanationLocale: input.explanationLocale }
    if (input.guruId) {
      const guru = await getGuru(ctx.db, user.id, input.guruId)
      if (!guru) throw new ApiError('not_found', `Guru ${input.guruId} not found`)
      checkTeaches(guru, plan)
      return guru
    }
    const preset = PRESET_GURUS.find((p) => canTeach(p, plan))
    if (!preset) throw new ApiError('invalid_input', 'cannot_teach', ['guruId: no preset Guru can teach this plan; choose your own'])
    const guru = await getGuru(ctx.db, user.id, (await ctx.presets())[preset.id] ?? '')
    if (!guru) throw new ApiError('internal', `Preset ${preset.id} is missing`)
    return guru
  }

  async function toDTO(row: PlanDraftRow): Promise<PlanDraftDTO> {
    const input = row.input as Input
    const user = await requireUser(ctx)
    const guru = await resolveGuru(ctx, { guruId: row.guruId })
    const provenance = row.graphId ? await graphMeta(ctx.db, row.graphId) : null
    const meta = provenance?.meta ?? null
    // A later rung's draft graph holds the plan's earlier rungs too; the counts are the draft's own.
    const nodes = provenance && row.graphId ? (await loadGraph(ctx.db, row.graphId)).nodes.filter((n) => row.levels.includes(n.level)) : []
    const failed = row.steps.find((s) => s.status === 'failed')
    const failure = row.status === 'failed' || row.status === 'cancelled'
      ? (FAILURES.find((f) => f === failed?.error) ?? (row.status === 'cancelled' ? 'cancelled' : 'failed'))
      : null
    const sources = meta?.sources ?? []
    const ladder = ladderOf({
      levels: levelsFor(input.kind), written: meta?.written ?? [], start: startOf(input), target: targetOf(input), current: row.levels[0] ?? targetOf(input),
    }).map((r) => ({ ...r, topics: nodes.filter((n) => n.level === r.level).length }))
    return {
      id: row.id,
      kind: input.kind,
      language: languageOf(input),
      topic: topicOf(input),
      status: row.status,
      guru: toGuruRef(guru, toLocale(user.uiLocale)),
      name: row.name,
      code: meta?.code ?? null,
      intro: row.intro,
      // A step's detail stays in main: the window and the phone see the failure, not the provider's words.
      steps: row.steps.map((s) => ({ id: s.id, status: s.status, ...(s.done !== undefined && { done: s.done }), ...(s.total !== undefined && { total: s.total }), ...(s.error !== undefined && { error: s.error }) })),
      counts: {
        sources: sources.length,
        checked: sources.filter((s) => s.checked).length,
        topics: nodes.length,
        unverified: nodes.filter((n) => n.support === 'none').length,
        clips: row.steps.find((s) => s.id === 'clips' && s.status === 'done')?.done ?? 0,
      },
      ladder,
      sources: sources.map((s) => ({ title: s.title, publisher: s.publisher, url: s.url, checked: s.checked })),
      failure,
      missingCore: (meta?.critic ?? []).flatMap((r) => r.missingCore.map((m) => m.title)),
      spentUsd: row.spentUsd,
      estimate: await estimateFor(input),
      planId: row.goalId,
    }
  }

  async function emit(id: string): Promise<void> {
    const user = await getFirstUser(ctx.db)
    const row = user && (await getDraft(ctx.db, user.id, id))
    if (row) ctx.emit({ type: 'plan.draft', draft: await toDTO(row) })
  }

  async function saveSteps(id: string, steps: DraftStep[]): Promise<void> {
    await saveDraftSteps(ctx.db, id, steps, ctx.clock())
    await emit(id)
  }

  /** A graph row of the draft's own: `gen-<draft id>`, then `-2`, `-3` for the rows that replace it. */
  async function newGraph(draftId: string, input: Input, ownerId: string, meta: GraphMeta, nodes: GraphNode[] = []): Promise<string> {
    let subject = `gen-${draftId}`
    for (let n = 2; await findGraph(ctx.db, subject, 1); n++) subject = `gen-${draftId}-${n}`
    const graph: Graph = { subject, targetLanguage: languageOf(input), version: 1, levels: [...levelsFor(input.kind)], nodes }
    const { graphId } = await importGraph(ctx.db, graph, 'draft', { origin: 'generated', ownerId, meta })
    return graphId
  }

  /** Points the draft at `graphId` (or none) and deletes the graph it pointed at, unless a plan uses it. */
  async function moveGraph(row: Pick<PlanDraftRow, 'id' | 'graphId'>, graphId: string | null): Promise<void> {
    await updateDraft(ctx.db, row.id, { graphId, updatedAt: ctx.clock() })
    if (row.graphId && row.graphId !== graphId) await deleteGraphIfUnused(ctx.db, row.graphId)
  }

  async function runNow(id: string): Promise<void> {
    const user = await getFirstUser(ctx.db)
    const first = user && (await getDraft(ctx.db, user.id, id))
    if (!user || !first || first.status !== 'writing' || !unfinished(first.steps) || queue.stopped.aborted) return
    const input = first.input as Input
    const controller = new AbortController()
    const quit = () => controller.abort(QUIT)
    queue.stopped.addEventListener('abort', quit)
    controllers.set(id, controller)
    const signal = controller.signal
    const llm = ctx.ai.llm()
    const tr = await isSeedLanguage(input)
    const seedGraph = (await seed()).graph
    const reserved = tr ? seedGraph.nodes.map((n) => n.id) : undefined
    const referenceOf = (level: string) => (tr ? coreReference(seedGraph, level) : [])
    // A later rung of a topic plan keeps the prefix its graph's topics already have.
    const planPrefix = first.goalId !== null && first.graphId ? (await loadGraph(ctx.db, first.graphId)).nodes[0]?.id.split('.')[0] : undefined
    const prefix = input.kind === 'language' ? input.language : (planPrefix ?? topicPrefix(id))
    const brief = briefOf(input, await resolveGuru(ctx, { guruId: first.guruId }))

    const spend = async (r: StepResult<unknown>) => {
      if (r.usd > 0) await addDraftSpend(ctx.db, id, r.usd)
    }
    /** An aborted call is a cancel, or on quit a step to run again on the next launch. */
    const failedWith = (step: DraftStepId, error: LlmErrorCode, detail?: string): DraftStep => {
      if (error === 'aborted') return signal.reason === QUIT ? { id: step, status: 'pending' } : { id: step, status: 'failed', error: 'cancelled' }
      const why = detail ? [...detail].slice(0, DETAIL_CAP).join('') : undefined
      console.warn(`[drafts] ${step} failed: ${error}${why ? ` (${why})` : ''}`)
      return { id: step, status: 'failed', error: FAILURE_FOR[error] ?? 'failed', ...(why && { detail: why }) }
    }
    const current = async () => {
      const row = await getDraft(ctx.db, user.id, id)
      if (!row) throw new Error(`Plan draft ${id} is gone`)
      return row
    }
    const graphOf = async (row: PlanDraftRow): Promise<{ graphId: string; meta: GraphMeta; graph: Graph }> => {
      const graphId = row.graphId
      const meta = graphId ? (await graphMeta(ctx.db, graphId))?.meta : null
      if (!graphId || !meta) throw new Error(`Plan draft ${id} has no graph`)
      return { graphId, meta, graph: await loadGraph(ctx.db, graphId) }
    }

    const steps: Record<DraftStepId, (llm: LlmPort, t: StepTools<DraftStepId>) => Promise<DraftStep>> = {
      async sources(port) {
        const r = await findSources(port, { ...brief, rungs: first.levels, web: input.web, signal })
        await spend(r)
        if (!r.ok) return failedWith('sources', r.error, r.detail)
        const row = await current()
        const meta: GraphMeta = {
          kind: input.kind, topic: topicOf(input), code: r.value.code, written: [], sources: r.value.sources, critic: [], reference: tr ? 'tr-cefr.v1' : null,
        }
        // A graph from a run a quit interrupted is replaced.
        await moveGraph(row, await newGraph(id, input, user.id, meta))
        await updateDraft(ctx.db, id, { name: r.value.name, intro: r.value.intro, updatedAt: ctx.clock() })
        return { id: 'sources', status: 'done', done: r.value.sources.length, total: r.value.sources.length }
      },

      async graph(port, { progress }) {
        const { graphId, meta: stored, graph } = await graphOf(await current())
        let meta = stored
        let nodes = graph.nodes
        for (const level of first.levels) {
          if (meta.written.includes(level)) continue
          const r = await writeRung(port, {
            ...brief, prefix, level, sources: meta.sources, earlier: nodes, reference: referenceOf(level), reserved, signal,
          })
          await spend(r)
          if (!r.ok) return failedWith('graph', r.error, r.detail)
          meta = { ...meta, written: [...meta.written, level] }
          await appendNodes(ctx.db, graphId, r.value.nodes, meta)
          ctx.graphChanged(graphId)
          nodes = [...nodes, ...r.value.nodes]
          progress(nodes.length)
        }
        return { id: 'graph', status: 'done', done: nodes.length, total: nodes.length }
      },

      async critic(port) {
        const row = await current()
        const { graphId, meta, graph } = await graphOf(row)
        const reports: CriticReport[] = []
        // A later rung's draft graph holds the plan's earlier rungs too; they are kept as they are.
        let kept: GraphNode[] = graph.nodes.filter((n) => !first.levels.includes(n.level))
        let changed = false
        const withReports = (): GraphMeta => ({ ...meta, critic: [...meta.critic.filter((r) => !first.levels.includes(r.level)), ...reports] })
        for (const level of first.levels) {
          const rung = graph.nodes.filter((n) => n.level === level)
          const reference = referenceOf(level)
          const common = { kind: input.kind, language: languageOf(input), locale: input.explanationLocale, prefix, level, sources: meta.sources, earlier: kept, reference, signal }
          const checked = await criticRung(port, { ...common, nodes: rung })
          await spend(checked)
          if (!checked.ok) return failedWith('critic', checked.error, checked.detail)
          let result = checked.value
          let renamed = result.issues.filter((i) => i.kind === 'renamed').length
          // A Turkish level that lacks core topics of the bundled course gets one repair, then is checked again.
          if (result.missing.length > 0) {
            const missing = reference.filter((r) => result.missing.includes(r.id))
            const repair = await repairRung(port, { ...brief, prefix, level, sources: meta.sources, earlier: kept, reference, reserved, signal, nodes: result.nodes, missing })
            await spend(repair)
            if (!repair.ok) return failedWith('critic', repair.error, repair.detail)
            renamed += repair.value.issues.filter((i) => i.kind === 'renamed').length
            const again = await criticRung(port, { ...common, nodes: repair.value.nodes })
            await spend(again)
            if (!again.ok) return failedWith('critic', again.error, again.detail)
            renamed += again.value.issues.filter((i) => i.kind === 'renamed').length
            result = { ...again.value, dropped: result.dropped + again.value.dropped, fixed: result.fixed + again.value.fixed }
          }
          const titles = new Map(reference.map((r) => [r.id, r.title]))
          reports.push({
            level, dropped: result.dropped, fixed: result.fixed, unverified: result.unverified, renamed,
            missingCore: result.missing.map((m) => ({ id: m, title: titles.get(m) ?? m })),
          })
          if (result.missing.length > 0) {
            await appendNodes(ctx.db, graphId, [], withReports())
            return { id: 'critic', status: 'failed', error: 'missing_core' }
          }
          if (JSON.stringify(result.nodes) !== JSON.stringify(rung)) changed = true
          kept = [...kept, ...result.nodes]
        }
        const after = withReports()
        // A draft graph has no plan yet, so a changed one is written whole as a fresh row; node ids never change in place.
        if (changed) await moveGraph(row, await newGraph(id, input, user.id, after, kept))
        else await appendNodes(ctx.db, graphId, [], after)
        ctx.graphChanged(graphId)
        const rungNodes = kept.filter((n) => first.levels.includes(n.level))
        const unverified = rungNodes.filter((n) => n.support === 'none').length
        return { id: 'critic', status: 'done', done: unverified, total: rungNodes.length }
      },

      async clips() {
        const language = languageOf(input)
        if (language === null) return { id: 'clips', status: 'skipped', error: 'no_clips_for_topics' }
        const { graph } = await graphOf(await current())
        const nodes = graph.nodes.filter((n) => first.levels.includes(n.level))
        const found = await deps.clipsFor({ userId: user.id, language, nodes })
        return { id: 'clips', status: 'done', done: found, total: nodes.length }
      },
    }

    const job = (async () => {
      const result = await runSteps<DraftStepId>({
        steps: first.steps,
        save: (s) => saveSteps(id, s),
        run: async (step, tools) => {
          if (!llm && step !== 'clips') return { id: step, status: 'failed', error: 'not_configured' }
          if (signal.aborted) return failedWith(step, 'aborted')
          return steps[step](llm as LlmPort, tools)
        },
        signal: queue.stopped,
        clock: ctx.clock,
        haltOnFailure: true,
        onError: (step, error) => console.error(`[drafts] ${step} failed`, error),
      })
      const failed = result.find((s) => s.status === 'failed')
      const status = failed ? (failed.error === 'cancelled' ? 'cancelled' : 'failed') : unfinished(result) ? 'writing' : 'ready'
      await updateDraft(ctx.db, id, { status, updatedAt: ctx.clock() })
      await emit(id)
      if (status === 'ready' && first.goalId !== null) await publish(id)
    })()
    running.set(id, job)
    try {
      await job
    } finally {
      running.delete(id)
      controllers.delete(id)
      queue.stopped.removeEventListener('abort', quit)
    }
  }

  function run(id: string): Promise<void> {
    return queue.run(id, () => runNow(id))
  }

  /** Aborts a running draft and waits for it to settle; a queued one is marked cancelled at its next step. */
  async function cancel(id: string): Promise<void> {
    const controller = controllers.get(id)
    if (controller) {
      controller.abort(CANCEL)
      await running.get(id)?.catch(() => {})
    }
    const user = await requireUser(ctx)
    const row = await getDraft(ctx.db, user.id, id)
    if (row?.status !== 'writing') return
    let marked = false
    const steps = row.steps.map((s): DraftStep => {
      if (marked || (s.status !== 'pending' && s.status !== 'running')) return s
      marked = true
      return { id: s.id, status: 'failed', error: 'cancelled' }
    })
    await updateDraft(ctx.db, id, { status: 'cancelled', steps, updatedAt: ctx.clock() })
    await emit(id)
  }

  async function startRun(id: string): Promise<void> {
    await emit(id)
    void run(id).catch(() => {})
  }

  /** One of the learner's plans, archived or not. */
  async function ownGoal(user: UserRow, id: string): Promise<GoalRow> {
    const goal = (await listGoals(ctx.db, user.id, { includeArchived: true })).find((g) => g.id === id)
    if (!goal) throw new ApiError('not_found', `Plan ${id} not found`)
    return goal
  }

  /** A plan's rung draft still being written, if any: at most one per plan. */
  async function rungDraftOf(userId: string, goalId: string): Promise<PlanDraftRow | null> {
    return (await listDrafts(ctx.db, userId, { goalId })).find((d) => d.status === 'writing') ?? null
  }

  /** Why the plan's next rung cannot be written now, or the rung and what writing it needs. */
  async function rungPlan(user: UserRow, goal: GoalRow): Promise<
    { refused: 'seed_plan' | 'all_written' | 'not_configured' | 'busy' | 'over_budget' } | { level: string; meta: GraphMeta; graph: Graph }
  > {
    const provenance = await graphMeta(ctx.db, goal.graphId)
    if (provenance?.origin !== 'generated' || !provenance.meta) return { refused: 'seed_plan' }
    const { graph } = await ctx.graphOf(goal)
    const level = nextRungOf(graph, provenance.meta.written, goal.targetLevel)
    if (level === null) return { refused: 'all_written' }
    if (!ctx.ai.llm()) return { refused: 'not_configured' }
    if (await rungDraftOf(user.id, goal.id)) return { refused: 'busy' }
    const one = estimateCost({ kind: goal.kind, rungs: 1, web: false }).usd.high - estimateCost({ kind: goal.kind, rungs: 0, web: false }).usd.high
    const status = await ctx.ai.status()
    if (one > Math.max(0, status.dailyBudgetUsd - status.spentTodayUsd)) return { refused: 'over_budget' }
    return { level, meta: provenance.meta, graph }
  }

  /** Starts a rung draft: its own graph row holds a copy of the plan's graph, so the critic's fixes never touch the plan's nodes. */
  async function startRung(user: UserRow, goal: GoalRow, level: string, meta: GraphMeta, graph: Graph): Promise<PlanDraftDTO> {
    // A failed or cancelled earlier try is replaced.
    for (const old of await listDrafts(ctx.db, user.id, { goalId: goal.id })) {
      await deleteDraft(ctx.db, user.id, old.id)
      if (old.graphId) await deleteGraphIfUnused(ctx.db, old.graphId)
    }
    const input = planInput(goal, user, graph)
    const guru = await resolveGuru(ctx, goal)
    const row = await createDraft(ctx.db, {
      userId: user.id, goalId: goal.id, guruId: guru.id, input, levels: [level], status: 'writing', steps: rungSteps(input.kind),
      name: goal.name, updatedAt: ctx.clock(),
    })
    const graphId = await newGraph(row.id, input, user.id, { ...meta, critic: [...meta.critic] }, graph.nodes)
    const updated = await updateDraft(ctx.db, row.id, { graphId, updatedAt: ctx.clock() })
    const dto = await toDTO(updated ?? row)
    ctx.emit({ type: 'plan.draft', draft: dto })
    void run(row.id).catch(() => {})
    return dto
  }

  async function write(goalId: string, level: string): Promise<PlanDraftDTO> {
    const user = await requireUser(ctx)
    const goal = await ownGoal(user, goalId)
    const planned = await rungPlan(user, goal)
    if ('refused' in planned) throw new ApiError('invalid_input', planned.refused, [`id: the next rung cannot be written now (${planned.refused})`])
    if (planned.level !== level) throw new ApiError('invalid_input', 'not_next', [`level: the next rung to write is ${planned.level}`])
    return startRung(user, goal, level, planned.meta, planned.graph)
  }

  /** A ready rung draft's nodes go onto the plan's own graph, appended; then the draft and its graph row are deleted. */
  async function publish(id: string): Promise<void> {
    const user = await getFirstUser(ctx.db)
    const row = user && (await getDraft(ctx.db, user.id, id))
    if (!user || !row?.goalId) return
    const goal = (await listGoals(ctx.db, user.id, { includeArchived: true })).find((g) => g.id === row.goalId)
    const planMeta = goal ? (await graphMeta(ctx.db, goal.graphId))?.meta : null
    const draftMeta = row.graphId ? (await graphMeta(ctx.db, row.graphId))?.meta : null
    if (goal && planMeta && draftMeta && row.graphId) {
      const levels = row.levels.filter((l) => !planMeta.written.includes(l))
      if (levels.length > 0) {
        const nodes = (await loadGraph(ctx.db, row.graphId)).nodes.filter((n) => levels.includes(n.level))
        const critic = [...planMeta.critic.filter((r) => !levels.includes(r.level)), ...draftMeta.critic.filter((r) => levels.includes(r.level))]
        await appendNodes(ctx.db, goal.graphId, nodes, { ...planMeta, written: [...planMeta.written, ...levels], critic })
        ctx.graphChanged(goal.graphId)
      }
    }
    await deleteDraft(ctx.db, user.id, row.id)
    if (row.graphId) await deleteGraphIfUnused(ctx.db, row.graphId)
    if (!goal) return
    ctx.emit({ type: 'data.changed', scope: 'progress' })
    if (goal.kind === 'language') deps.journey?.()
  }

  /** The share of the plan's last written rung the learner has mastered. */
  async function masteredShare(user: UserRow, goal: GoalRow, graph: Graph, meta: GraphMeta): Promise<number> {
    const last = [...meta.written].sort((a, b) => graph.levels.indexOf(a) - graph.levels.indexOf(b)).at(-1)
    const nodes = graph.nodes.filter((n) => n.level === last)
    if (nodes.length === 0) return 0
    const state = deriveLearnerState({ graph, evidence: await listEvidence(ctx.db, user.id), nodesWithCards: await nodeIdsWithCards(ctx.db, user.id), now: ctx.clock() })
    return nodes.filter((n) => state.mastered.has(n.id)).length / nodes.length
  }

  const api: DraftsApi = {
    async estimatePlan(i) {
      await requireUser(ctx)
      return estimateFor(normalized(i))
    },

    async draftPlan(i) {
      const user = await requireUser(ctx)
      const input = normalized(i)
      if (!ctx.ai.llm()) throw new ApiError('invalid_input', 'not_configured', ['ai: writing this plan needs AI'])
      const estimate = await estimateFor(input)
      if (!estimate.fits) {
        throw new ApiError('invalid_input', 'over_budget', [`estimate: up to $${estimate.usd.high} with $${estimate.remainingUsd} left today`])
      }
      const guru = await guruFor(user, input)
      const row = await createDraft(ctx.db, {
        userId: user.id, guruId: guru.id, input, levels: rungsOf(input), status: 'writing', steps: initialSteps(input.kind), updatedAt: ctx.clock(),
      })
      const dto = await toDTO(row)
      ctx.emit({ type: 'plan.draft', draft: dto })
      void run(row.id).catch(() => {})
      return dto
    },

    async listPlanDrafts(i) {
      const user = await requireUser(ctx)
      // With a plan: the later rung being written for it.
      const rows = i?.planId
        ? (await listDrafts(ctx.db, user.id, { goalId: i.planId })).filter((d) => d.status !== 'cancelled')
        : await listDrafts(ctx.db, user.id, { open: true })
      return Promise.all(rows.map(toDTO))
    },

    async getPlanDraft({ id }) {
      return toDTO((await own(id)).row)
    },

    async cancelPlanDraft({ id }) {
      await own(id)
      await cancel(id)
      return toDTO((await own(id)).row)
    },

    async rewritePlanDraft({ id }) {
      const { user, row } = await own(id)
      if (row.goalId !== null) throw new ApiError('invalid_input', 'not_ready', ['id: this draft is already a plan'])
      if (!ctx.ai.llm()) throw new ApiError('invalid_input', 'not_configured', ['ai: writing this plan needs AI'])
      const input = row.input as Input
      if (row.status === 'ready') {
        // "Write it again": the sources are kept, so research is not paid twice.
        const steps = row.steps.map((s): DraftStep => (s.id === 'sources' || s.status === 'skipped' ? s : { id: s.id, status: 'pending' }))
        if (!(await leftFits({ ...row, graphId: null }, steps))) throw new ApiError('invalid_input', 'over_budget', ['estimate: more than is left today'])
        const meta = row.graphId ? (await graphMeta(ctx.db, row.graphId))?.meta : null
        if (!meta) throw new ApiError('internal', `Plan draft ${id} has no graph`)
        await moveGraph(row, await newGraph(id, input, user.id, { ...meta, written: [], critic: [] }))
        await updateDraft(ctx.db, id, { status: 'writing', steps, updatedAt: ctx.clock() })
      } else if (row.status === 'failed' || row.status === 'cancelled') {
        // "Continue": the failed step and those after it run again.
        const from = row.steps.findIndex((s) => s.status === 'failed' || s.status === 'pending' || s.status === 'running')
        const steps = row.steps.map((s, i): DraftStep => (i >= from && s.status !== 'skipped' ? { id: s.id, status: 'pending' } : s))
        if (!(await leftFits(row, steps))) throw new ApiError('invalid_input', 'over_budget', ['estimate: more than is left today'])
        await updateDraft(ctx.db, id, { status: 'writing', steps, updatedAt: ctx.clock() })
      } else {
        throw new ApiError('invalid_input', 'not_ready', ['id: the plan is still being written'])
      }
      await startRun(id)
      return toDTO((await own(id)).row)
    },

    async discardPlanDraft({ id }) {
      const { user } = await own(id)
      await cancel(id)
      const row = await getDraft(ctx.db, user.id, id)
      await deleteDraft(ctx.db, user.id, id)
      if (row?.graphId) await deleteGraphIfUnused(ctx.db, row.graphId)
    },

    async makePlanFromDraft({ draftId, name }) {
      const { user, row } = await own(draftId)
      if (row.status !== 'ready' || row.goalId !== null || !row.graphId) throw new ApiError('invalid_input', 'not_ready', ['draftId: the plan is not written yet'])
      const input = row.input as Input
      const graphId = row.graphId
      const startLevel = startOf(input)
      if (input.explanationLocale !== user.explanationLocale) await userApi(ctx).setLocale({ locale: input.explanationLocale, scope: 'explanation' })
      const goal = await createGoal(ctx.db, {
        userId: user.id,
        graphId,
        kind: input.kind,
        topic: topicOf(input),
        targetLevel: targetOf(input),
        minutesPerDay: input.minutesPerDay,
        startMode: input.kind === 'language' ? input.start.mode : 'new',
        startLevel,
        name: name ?? row.name,
        guruId: row.guruId ?? (await ctx.presets())[AHMET],
        nativeLanguage: input.nativeLanguage,
        purpose: input.purpose ?? null,
        interests: input.interests ?? [],
        deadline: input.targetDate ? endOfLocalDay(input.targetDate, user.timeZone) : null,
        days: input.days ?? EVERY_DAY,
      })
      const placement = input.kind === 'language' && input.start.mode === 'test'
      // As createPlan: the plan in progress stays active, unless there is none or the placement test runs now.
      if (user.activeGoalId === null || placement) await setActiveGoal(ctx.db, user.id, goal.id)
      const { graph } = await ctx.graphOf({ graphId })
      if (startLevel !== null) await assumeKnownLevel(ctx, user.id, graph, startLevel)
      await consolidate(ctx, await requireUser(ctx), goal)
      await setup.start(goal.id, input.kind === 'language' ? { native: true, clips: true } : { native: false, clips: false })
      await deleteDraft(ctx.db, user.id, row.id)
      const plan = (await listPlans(ctx, await requireUser(ctx))).find((p) => p.id === goal.id)
      if (!plan) throw new ApiError('internal', `Plan ${goal.id} missing right after making it`)
      return { plan, next: placement ? 'placement' : 'today' }
    },

    async writeNextRung({ id }) {
      const user = await requireUser(ctx)
      const goal = await ownGoal(user, id)
      const planned = await rungPlan(user, goal)
      if ('refused' in planned) throw new ApiError('invalid_input', planned.refused, [`id: the next rung cannot be written now (${planned.refused})`])
      await startRung(user, goal, planned.level, planned.meta, planned.graph)
      return listPlans(ctx, await requireUser(ctx))
    },
  }

  return {
    api,
    run,
    write,

    async writeIfDue(goalId) {
      try {
        const user = await requireUser(ctx)
        const goal = await ownGoal(user, goalId)
        const planned = await rungPlan(user, goal)
        if ('refused' in planned) return
        if ((await masteredShare(user, goal, planned.graph, planned.meta)) < NEXT_RUNG_AT) return
        await startRung(user, goal, planned.level, planned.meta, planned.graph)
      } catch (error) {
        console.warn('[drafts] the next rung was not started', error)
      }
    },

    async resume() {
      const user = await getFirstUser(ctx.db)
      if (!user) return
      const now = ctx.clock().getTime()
      const runs: Promise<void>[] = []
      for (const row of await listDrafts(ctx.db, user.id)) {
        const age = now - row.updatedAt.getTime()
        if (row.goalId === null && (age > UNUSED_MS || (row.status === 'cancelled' && age > CANCELLED_MS))) {
          await deleteDraft(ctx.db, user.id, row.id)
          if (row.graphId) await deleteGraphIfUnused(ctx.db, row.graphId)
          continue
        }
        // A rung written before a quit but not yet on its plan's graph goes there now.
        if (row.goalId !== null && row.status === 'ready') {
          await publish(row.id)
          continue
        }
        if (row.status !== 'writing' || !unfinished(row.steps)) continue
        // A step a quit interrupted runs again from its start.
        const steps = row.steps.map((s): DraftStep => (s.status === 'running' ? { id: s.id, status: 'pending' } : s))
        // What is left must still fit today's budget, as for Continue; otherwise that step fails with budget, with no call.
        if (ctx.ai.llm() && !(await leftFits(row, steps))) {
          const at = steps.findIndex((s) => s.status === 'pending')
          const failed = steps.map((s, i): DraftStep => (i === at ? { id: s.id, status: 'failed', error: 'budget' } : s))
          await saveDraftSteps(ctx.db, row.id, failed, ctx.clock())
          await updateDraft(ctx.db, row.id, { status: 'failed', updatedAt: ctx.clock() })
          await emit(row.id)
          continue
        }
        await saveDraftSteps(ctx.db, row.id, steps, ctx.clock())
        runs.push(run(row.id))
      }
      await Promise.all(runs)
    },

    stop() {
      queue.stop()
      for (const controller of controllers.values()) controller.abort(QUIT)
    },
  }
}
