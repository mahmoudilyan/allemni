import { ApiError, type PlanRefInput, type PlanSetupDTO, SUGGESTED_CHANNELS, type SuggestedChannel, suggestedFor, type AllemniApi } from '@allemni/contract'
import {
  createSource, deleteSource, getFirstUser, getPlanSetup, type GoalRow, listGoals, listSources, savePlanSetup, setSourceStatus, type SetupStep, type SetupStepId,
} from '@allemni/db'
import type { YtDlpResult } from '../library/ytdlp-bin'
import type { ServiceContext } from './context'
import { createSerialQueue, runSteps, type StepTools } from './jobs'
import { requireUser } from './user'

type SetupApi = Pick<AllemniApi, 'getPlanSetup' | 'retryPlanSetup'>

/** Matches the plan's roadmap topics to clips and sentences; `report` counts topics. */
export type MatchJourney = (goalId: string, report: (done: number, total: number) => void) => Promise<{ nodes: number; clips: number; sentences: number }>

export interface SetupDeps {
  /** yt-dlp on this Mac, downloading the pinned build when it is missing. */
  ytDlp(o: { onProgress: (done: number, total: number) => void; signal: AbortSignal }): Promise<YtDlpResult>
  /** Imports a channel's captions into its source row; settles once the row is ready or failed. */
  indexChannel(a: { sourceId: string; url: string; language: string; ytDlp: string }): Promise<void>
  materials: Pick<AllemniApi, 'getFreeSources' | 'installFreeSource'>
  matchJourney: MatchJourney
  /** The suggested channels of a language; none for a language without a list. */
  channels: (language: string) => readonly SuggestedChannel[]
  /** How often a running Tatoeba install is checked on. */
  pollMs?: number
}

export interface PlanSetup {
  api: SetupApi
  /** Records a new plan's steps, then runs them in the background. */
  start(goalId: string, materials: { native: boolean; clips: boolean }): Promise<void>
  /** Runs the plan's unfinished steps. Plans run one at a time; asking for a plan already queued joins it. */
  run(goalId: string): Promise<void>
  /** On launch: plans from before setup existed get one, and every unfinished setup runs again. */
  resume(): Promise<void>
  /** On quit: cancels a yt-dlp download in flight, leaving no `.part`, and starts no further step. */
  stop(): void
}

/** Tatoeba sentences, like the other free sources, are Turkish only. */
const SENTENCES_LANG = 'tr'
const POLL_MS = 1000

export const suggestedChannels = (list: readonly SuggestedChannel[] = SUGGESTED_CHANNELS) => (language: string) => (language === 'tr' ? list : [])

function initialSteps(materials: { native: boolean; clips: boolean }): SetupStep[] {
  const step = (id: SetupStepId, on: boolean): SetupStep => (on ? { id, status: 'pending' } : { id, status: 'skipped', error: 'off' })
  return [step('ytdlp', materials.clips), step('channels', materials.clips), step('tatoeba', materials.native), step('match', true)]
}

const unfinished = (steps: SetupStep[]) => steps.some((s) => s.status === 'pending' || s.status === 'running')

export function createPlanSetup(ctx: ServiceContext, deps: SetupDeps): PlanSetup {
  const pollMs = deps.pollMs ?? POLL_MS
  const wait = () => new Promise((resolve) => setTimeout(resolve, pollMs))
  const queue = createSerialQueue({ label: 'setup' })
  // Quitting cancels a yt-dlp download in flight and starts no further step.
  const download = queue.stopped

  async function save(goalId: string, steps: SetupStep[]): Promise<void> {
    await savePlanSetup(ctx.db, goalId, steps, ctx.clock())
    ctx.emit({ type: 'plan.setup', goalId, steps })
  }

  async function runNow(goalId: string): Promise<void> {
    const row = await getPlanSetup(ctx.db, goalId)
    const user = await getFirstUser(ctx.db)
    const goal = user && (await listGoals(ctx.db, user.id, { includeArchived: true })).find((g) => g.id === goalId)
    if (!row || !user || !goal || !unfinished(row.steps)) return
    const language = (await ctx.graphOf(goal)).graph.targetLanguage ?? ''

    const run: Record<SetupStepId, (t: StepTools<SetupStepId>) => Promise<SetupStep>> = {
      async ytdlp({ progress }) {
        const found = await deps.ytDlp({ onProgress: progress, signal: download })
        if ('path' in found) return { id: 'ytdlp', status: 'done' }
        // Cancelled by quitting: the next launch downloads it again.
        return found.error === 'cancelled' ? { id: 'ytdlp', status: 'pending' } : { id: 'ytdlp', status: 'failed', error: found.error }
      },
      channels: ({ progress, status }) => addChannels(goal, language, status('ytdlp') === 'done', progress),
      async tatoeba() {
        if (language !== SENTENCES_LANG) return { id: 'tatoeba', status: 'skipped', error: 'no_sentences_for_language' }
        return installTatoeba()
      },
      async match({ progress }) {
        const { nodes } = await deps.matchJourney(goalId, progress)
        return { id: 'match', status: 'done', done: nodes, total: nodes }
      },
    }

    await runSteps<SetupStepId>({
      steps: row.steps,
      save: (steps) => save(goalId, steps),
      run: (id, tools) => run[id](tools),
      signal: download,
      clock: ctx.clock,
      onError: (id, error) => console.error(`[setup] ${id} failed`, error),
    })
  }

  /**
   * The suggested channels up to the plan's level, as sources shared by every plan of the language,
   * so a second plan finds them added. Indexed one after another before matching starts.
   */
  async function addChannels(goal: GoalRow, language: string, haveYtDlp: boolean, report: (done: number, total: number) => void): Promise<SetupStep> {
    const wanted = suggestedFor(deps.channels(language), goal.targetLevel)
    if (wanted.length === 0) return { id: 'channels', status: 'skipped', error: 'no_channels_for_language' }
    // Imports a quit interrupted are failed first, so they are added again below.
    await deps.materials.getFreeSources()
    const rows = (await listSources(ctx.db, goal.userId, { goalId: goal.id, language })).filter((r) => r.kind === 'youtube')
    const missing = wanted.filter((c) => !rows.some((r) => r.uri === c.url && r.status !== 'failed'))
    let ready = wanted.length - missing.length
    if (missing.length === 0) return { id: 'channels', status: 'done', done: ready, total: wanted.length }
    const found = haveYtDlp ? await deps.ytDlp({ onProgress: () => {}, signal: download }) : null
    if (!found || !('path' in found)) return { id: 'channels', status: 'failed', error: 'yt_dlp_missing' }
    for (const channel of missing) {
      for (const old of rows.filter((r) => r.uri === channel.url)) await deleteSource(ctx.db, goal.userId, old.id)
      const source = await createSource(ctx.db, { userId: goal.userId, goalId: null, kind: 'youtube', title: channel.title, uri: channel.url, language })
      await setSourceStatus(ctx.db, source.id, { status: 'indexing' })
      ctx.emit({ type: 'data.changed', scope: 'library' })
      report(ready, wanted.length)
      await deps.indexChannel({ sourceId: source.id, url: channel.url, language, ytDlp: found.path })
      const after = (await listSources(ctx.db, goal.userId, { goalId: null, language })).find((r) => r.id === source.id)
      if (after?.status === 'ready') ready++
    }
    return ready > 0
      ? { id: 'channels', status: 'done', done: ready, total: wanted.length }
      : { id: 'channels', status: 'failed', error: 'no_captions' }
  }

  /** Tatoeba is shared by every Turkish plan: installed is done, installing is waited for, else it is installed once. */
  async function installTatoeba(): Promise<SetupStep> {
    let asked = false
    for (;;) {
      const tatoeba = (await deps.materials.getFreeSources()).find((s) => s.id === 'tatoeba')
      if (tatoeba?.status === 'ready') return { id: 'tatoeba', status: 'done' }
      if (tatoeba?.status === 'failed' && asked) return { id: 'tatoeba', status: 'failed', error: tatoeba.error ?? 'failed' }
      if (tatoeba?.status !== 'running') {
        try {
          await deps.materials.installFreeSource({ id: 'tatoeba' })
          asked = true
        } catch (error) {
          // Another free source is installing; Tatoeba's turn comes after it.
          if (!(error instanceof ApiError && error.code === 'not_ready')) throw error
        }
      }
      await wait()
    }
  }

  function run(goalId: string): Promise<void> {
    return queue.run(goalId, () => runNow(goalId))
  }

  /** The setup of the learner's plan `planId`, else of the active plan; `not_found` for a plan that is not theirs. */
  async function planSetup(i?: PlanRefInput): Promise<PlanSetupDTO | null> {
    const user = await requireUser(ctx)
    if (i && !(await listGoals(ctx.db, user.id, { includeArchived: true })).some((g) => g.id === i.planId)) {
      throw new ApiError('not_found', `Plan ${i.planId} not found`)
    }
    const goalId = i?.planId ?? user.activeGoalId
    const row = goalId ? await getPlanSetup(ctx.db, goalId) : null
    return row && { planId: row.goalId, steps: row.steps }
  }

  return {
    api: {
      getPlanSetup: planSetup,

      async retryPlanSetup(i) {
        const setup = await planSetup(i)
        if (!setup) return null
        const retry = setup.steps.some((s) => s.status === 'failed')
        const steps = setup.steps.map((s): SetupStep => (s.status === 'failed' || (retry && s.id === 'match') ? { id: s.id, status: 'pending' } : s))
        await save(setup.planId, steps)
        void run(setup.planId).catch(() => {})
        return { planId: setup.planId, steps }
      },
    },

    async start(goalId, materials) {
      await save(goalId, initialSteps(materials))
      void run(goalId).catch(() => {})
    },

    run,

    async resume() {
      const user = await getFirstUser(ctx.db)
      if (!user) return
      const runs: Promise<void>[] = []
      for (const goal of await listGoals(ctx.db, user.id)) {
        let row = await getPlanSetup(ctx.db, goal.id)
        if (!row) {
          await save(goal.id, initialSteps({ native: true, clips: true }))
          row = await getPlanSetup(ctx.db, goal.id)
        }
        if (row && unfinished(row.steps)) runs.push(run(goal.id))
      }
      await Promise.all(runs)
    },

    stop() {
      queue.stop()
    },
  }
}
