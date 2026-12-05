import { ApiError, INTERESTS, NATIVE_LANGUAGES, PLAN_LANGUAGES, type PlanDTO, PURPOSES, type AllemniApi } from '@allemni/contract'
import {
  AHMET, assumeThroughLevel, buildRoadmap, deriveLearnerState, EVERY_DAY, type Graph, ladderOf, type LearnerState, localDayKey, PRESET_GURUS,
} from '@allemni/core'
import {
  archiveGoal, createGoal, deleteGoal, getGuru, type GoalRow, type GraphProvenance, graphMeta, type GuruWithSkills, listAssumed, listEvidence, listGoals,
  listGurus, moveGoal, nodeIdsWithCards, setActiveGoal, unarchiveGoal, updateGoal, type UserRow,
} from '@allemni/db'
import { consolidate } from './consolidate'
import type { ServiceContext } from './context'
import { checkTeaches, taughtPlan, toGuruRef } from './gurus'
import { assumeWithCards } from './placement'
import type { PlanSetup } from './setup'
import { toLocale } from './practice'
import { endOfLocalDay, requireUser, userApi } from './user'

type PlansApi = Pick<
  AllemniApi,
  'listPlans' | 'listLanguages' | 'createPlan' | 'setActivePlan' | 'archivePlan' | 'updatePlan' | 'unarchivePlan' | 'deletePlan' | 'movePlan'
>

/** What the Materials step sets up once a plan exists, in the background; nothing in it can fail the plan. */
export type PlanSetupStart = Pick<PlanSetup, 'start'>

const NO_SETUP: PlanSetupStart = { start: async () => undefined }

/** One plan's graph, where it came from, and the learner's state on it. */
interface PlanGraph {
  graph: Graph
  provenance: GraphProvenance
  state: LearnerState
}

/** The learner's unarchived plans, in their order; archived ones too when asked. Each reads its own graph. */
export async function listPlans(ctx: ServiceContext, user: UserRow, o: { includeArchived?: boolean } = {}): Promise<PlanDTO[]> {
  const goals = await listGoals(ctx.db, user.id, o)
  if (goals.length === 0) return []
  const evidence = await listEvidence(ctx.db, user.id)
  const nodesWithCards = await nodeIdsWithCards(ctx.db, user.id)
  // Plans on one graph share it. The same state the roadmap and progress read, so a plan's counts match them.
  const graphs = new Map<string, Promise<PlanGraph>>()
  const planGraph = (goal: GoalRow): Promise<PlanGraph> => {
    let found = graphs.get(goal.graphId)
    if (!found) {
      found = (async () => {
        const { graph } = await ctx.graphOf(goal)
        const provenance = (await graphMeta(ctx.db, goal.graphId)) ?? { origin: 'seed', ownerId: null, meta: null }
        return { graph, provenance, state: deriveLearnerState({ graph, evidence, nodesWithCards, now: ctx.clock() }) }
      })()
      graphs.set(goal.graphId, found)
    }
    return found
  }
  // One read for every plan's Guru; a plan with none, or whose Guru is gone, has Ahmet.
  const gurus = await listGurus(ctx.db, user.id)
  const byId = new Map(gurus.map((g) => [g.id, g]))
  const ahmet = gurus.find((g) => g.origin === 'preset' && g.presetId === AHMET)
  if (!ahmet) throw new ApiError('internal', 'Ahmet is missing')
  const locale = toLocale(user.uiLocale)
  return Promise.all(goals.map(async (goal) =>
    toPlanDTO(goal, await planGraph(goal), user, toGuruRef((goal.guruId && byId.get(goal.guruId)) || ahmet, locale, PRESET_GURUS))))
}

/** `targetChanged` runs after a plan's target level changes, so its clips are matched to the new set of topics. */
export function plansApi(ctx: ServiceContext, setup: PlanSetupStart = NO_SETUP, targetChanged: () => void = () => {}): PlansApi {
  /** Re-reads the user, since the active plan may have just changed. */
  async function plans(): Promise<PlanDTO[]> {
    return listPlans(ctx, await requireUser(ctx))
  }

  /** The Guru a new plan on `graphId` asks for: the learner's or a preset, speaking the plan's language. */
  async function planGuru(user: UserRow, guruId: string, graphId: string): Promise<GuruWithSkills> {
    const guru = await getGuru(ctx.db, user.id, guruId)
    if (!guru) throw new ApiError('not_found', `Guru ${guruId} not found`)
    checkTeaches(guru, await taughtPlan(ctx, { graphId, kind: 'language' }, user))
    return guru
  }

  /** One of the learner's plans, archived or not. */
  async function ownGoal(user: UserRow, id: string): Promise<GoalRow> {
    const goal = (await listGoals(ctx.db, user.id, { includeArchived: true })).find((g) => g.id === id)
    if (!goal) throw new ApiError('not_found', `Plan ${id} not found`)
    return goal
  }

  return {
    async listPlans(i) {
      return listPlans(ctx, await requireUser(ctx), { includeArchived: i?.includeArchived })
    },

    // A language with a bundled course can always be planned; any other needs AI to write its plan.
    async listLanguages() {
      const { graph } = await ctx.seed()
      // Before onboarding there is no learner, so no AI either.
      const ai = await ctx.ai.status().then((s) => s.state === 'ready', () => false)
      return PLAN_LANGUAGES.map((language) => {
        const offline = language === graph.targetLanguage
        return { language, available: offline || ai, offline }
      })
    },

    // The built-in course's path: a plan on the bundled graph. Plans the AI writes are made from drafts.
    async createPlan(i) {
      const user = await requireUser(ctx)
      const { graphId, graph } = await ctx.seed()
      if (i.language !== graph.targetLanguage) {
        throw new ApiError('invalid_input', `No roadmap for ${i.language} yet`, [`language: only ${graph.targetLanguage ?? 'none'} is available`])
      }
      checkNativeLanguage(i.nativeLanguage, i.language)
      const guruId = i.guruId === undefined ? (await ctx.presets())[AHMET] : (await planGuru(user, i.guruId, graphId)).id
      const target = levelIndex(graph, i.targetLevel)
      const startLevel = i.start.mode === 'known' ? i.start.level : null
      if (startLevel !== null) {
        const known = graph.levels.indexOf(startLevel)
        if (known < 0 || known > target) {
          throw new ApiError('invalid_input', `Known level ${startLevel} is not within the plan`, [`start.level: one of ${graph.levels.slice(0, target + 1).join(', ')}`])
        }
      }

      if (i.explanationLocale !== user.explanationLocale) await userApi(ctx).setLocale({ locale: i.explanationLocale, scope: 'explanation' })
      const goal = await createGoal(ctx.db, {
        userId: user.id, graphId, targetLevel: i.targetLevel, minutesPerDay: i.minutesPerDay, startMode: i.start.mode, startLevel,
        name: i.name ?? null,
        guruId,
        nativeLanguage: i.nativeLanguage,
        purpose: i.purpose ?? null,
        interests: i.interests ?? [],
        deadline: i.targetDate ? endOfLocalDay(i.targetDate, user.timeZone) : null,
        days: i.days ?? EVERY_DAY,
      })
      // A new plan never takes over the one in progress, unless there is none or its placement test runs now.
      if (user.activeGoalId === null || i.start.mode === 'test') await setActiveGoal(ctx.db, user.id, goal.id)
      if (startLevel !== null) await assumeKnownLevel(ctx, user.id, graph, startLevel)
      await consolidate(ctx, await requireUser(ctx), goal)
      // The boundary turns both on when left out; a direct caller that leaves them out asks for neither.
      await setup.start(goal.id, i.materials ?? { native: false, clips: false })

      const plan = (await plans()).find((p) => p.id === goal.id)
      if (!plan) throw new ApiError('internal', `Plan ${goal.id} missing right after creating it`)
      return { plan, next: i.start.mode === 'test' ? 'placement' : 'today' }
    },

    async setActivePlan(i) {
      const user = await requireUser(ctx)
      if (!(await setActiveGoal(ctx.db, user.id, i.id))) throw new ApiError('not_found', `Plan ${i.id} not found`)
      await consolidate(ctx, await requireUser(ctx))
      return plans()
    },

    async archivePlan(i) {
      const user = await requireUser(ctx)
      if (!(await archiveGoal(ctx.db, user.id, i.id, ctx.clock()))) throw new ApiError('not_found', `Plan ${i.id} not found`)
      return plans()
    },

    // The roadmap reads mastery from evidence, so a new target only changes which levels it shows.
    async updatePlan({ id, explanationLocale, targetDate, ...patch }) {
      const user = await requireUser(ctx)
      const { graph } = await ctx.graphOf(await ownGoal(user, id))
      if (patch.targetLevel !== undefined) levelIndex(graph, patch.targetLevel)
      if (patch.nativeLanguage !== undefined && graph.targetLanguage !== null) checkNativeLanguage(patch.nativeLanguage, graph.targetLanguage)
      const deadline = targetDate === undefined ? {} : { deadline: targetDate === null ? null : endOfLocalDay(targetDate, user.timeZone) }
      const updated = await updateGoal(ctx.db, user.id, id, { ...patch, ...deadline })
      if (!updated) throw new ApiError('not_found', `Plan ${id} not found`)
      if (patch.targetLevel !== undefined) targetChanged()
      if (explanationLocale !== undefined && explanationLocale !== user.explanationLocale) {
        await userApi(ctx).setLocale({ locale: explanationLocale, scope: 'explanation' })
      }
      // The plan that changed, which need not be the active one.
      await consolidate(ctx, await requireUser(ctx), updated)
      return plans()
    },

    // At an end the order stays as it is; only a plan that is not the learner's is an error.
    async movePlan({ id, direction }) {
      const user = await requireUser(ctx)
      await ownGoal(user, id)
      await moveGoal(ctx.db, user.id, id, direction)
      return plans()
    },

    async unarchivePlan(i) {
      const user = await requireUser(ctx)
      if (!(await unarchiveGoal(ctx.db, user.id, i.id))) throw new ApiError('not_found', `Plan ${i.id} not found`)
      await consolidate(ctx, await requireUser(ctx))
      return plans()
    },

    async deletePlan(i) {
      const user = await requireUser(ctx)
      if (!(await deleteGoal(ctx.db, user.id, i.id))) throw new ApiError('not_found', `Plan ${i.id} not found`)
      await consolidate(ctx, await requireUser(ctx))
      return plans()
    },
  }
}

function levelIndex(graph: Graph, level: string): number {
  const index = graph.levels.indexOf(level)
  if (index < 0) throw new ApiError('invalid_input', `Unknown level ${level}`, [`targetLevel: not one of ${graph.levels.join(', ')}`])
  return index
}

function checkNativeLanguage(native: string, language: string): void {
  if (native === language) throw new ApiError('invalid_input', 'Native language is the language to learn', ['nativeLanguage: must differ from the language to learn'])
}

/** A stored value back as one of `list`'s, or null when it is not one. */
function oneOf<T extends string>(list: readonly T[], value: string | null): T | null {
  return list.find((v) => v === value) ?? null
}

function languageName(language: string, locale: string): string {
  return new Intl.DisplayNames([locale], { type: 'language' }).of(language) ?? language.toUpperCase()
}

/** "I know this level": untouched nodes through it become assumed, with light review cards. Progress is never downgraded. */
export async function assumeKnownLevel(ctx: ServiceContext, userId: string, graph: Graph, level: string): Promise<void> {
  const state = deriveLearnerState({
    graph,
    evidence: await listEvidence(ctx.db, userId),
    nodesWithCards: await nodeIdsWithCards(ctx.db, userId),
    assumed: await listAssumed(ctx.db, userId),
    now: ctx.clock(),
  })
  await assumeWithCards(ctx, userId, graph, assumeThroughLevel(graph, level, state), 'known_level')
}

function toPlanDTO(goal: GoalRow, { graph, provenance, state }: PlanGraph, user: UserRow, guru: PlanDTO['guru']): PlanDTO {
  const roadmap = buildRoadmap(graph, state, { targetLevel: goal.targetLevel })
  const open = new Set(roadmap.filter((e) => e.status !== 'mastered').map((e) => e.level))
  const language = graph.targetLanguage
  const currentLevel = graph.levels.find((level) => open.has(level)) ?? goal.targetLevel
  const written = provenance.meta?.written ?? graph.levels.filter((level) => graph.nodes.some((n) => n.level === level))
  const ladder = ladderOf({
    levels: graph.levels, written, start: goal.startMode === 'known' ? goal.startLevel : null, target: goal.targetLevel, current: currentLevel,
  }).map((rung) => ({ ...rung, topics: roadmap.filter((e) => e.level === rung.level).length }))
  return {
    id: goal.id,
    name: goal.name ?? (language === null ? (goal.topic ?? graph.subject) : languageName(language, user.uiLocale)),
    customName: goal.name,
    archived: goal.archivedAt !== null,
    subject: graph.subject,
    kind: goal.kind,
    topic: goal.topic,
    code: provenance.meta?.code ?? (language ?? graph.subject).slice(0, 3).toUpperCase(),
    origin: provenance.origin,
    language,
    ladder,
    targetLevel: goal.targetLevel,
    minutesPerDay: goal.minutesPerDay,
    explanationLocale: toLocale(user.explanationLocale),
    startMode: goal.startMode,
    startLevel: goal.startLevel,
    nativeLanguage: oneOf(NATIVE_LANGUAGES, goal.nativeLanguage),
    purpose: oneOf(PURPOSES, goal.purpose),
    interests: goal.interests.flatMap((i) => oneOf(INTERESTS, i) ?? []),
    targetDate: goal.deadline ? localDayKey(goal.deadline, user.timeZone) : null,
    progress: {
      mastered: roadmap.filter((e) => e.status === 'mastered').length,
      total: roadmap.length,
      currentLevel,
    },
    active: goal.id === user.activeGoalId,
    guru,
    days: goal.days,
  }
}
