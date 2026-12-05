import { ApiError, type RoadmapDTO, type AllemniApi } from '@allemni/contract'
import { buildRoadmap, deriveLearnerState, type Evidence, type Graph, type RoadmapEntry } from '@allemni/core'
import { getActiveGoal, type GoalRow, journeyClipCounts, listEvidence, nodeIdsWithCards, type UserRow } from '@allemni/db'
import type { ServiceContext } from './context'
import { progress } from './progress'
import { completeNewNode, nodeRef, startSession, submitReview } from './session'
import { requireUser } from './user'

type LearningApi = Pick<AllemniApi, 'getRoadmap' | 'startSession' | 'submitReview' | 'completeNewNode' | 'getProgress'>

type DerivedState = ReturnType<typeof deriveLearnerState>

/** Everything the learning services read about one learner at one instant. */
export interface Snapshot {
  user: UserRow
  goal: GoalRow
  graph: Graph
  evidence: Evidence[]
  state: DerivedState
  roadmap: RoadmapEntry[]
  now: Date
}

/** What one read of the learner's history gives every plan's snapshot. Plans on one graph share its derived state through `states`. */
export interface LearnerRead {
  evidence: Evidence[]
  nodesWithCards: Set<string>
  /** Derived learner state by graph id, filled as plans are read. */
  states?: Map<string, DerivedState>
}

/** The learner's history, read once for several plans' snapshots. */
export async function readLearner(ctx: ServiceContext, user: UserRow): Promise<LearnerRead> {
  return { evidence: await listEvidence(ctx.db, user.id), nodesWithCards: await nodeIdsWithCards(ctx.db, user.id), states: new Map() }
}

/** Any plan's snapshot at `now`; `read` shares one history read across plans. */
export async function snapshotOf(ctx: ServiceContext, user: UserRow, goal: GoalRow, now: Date, read?: LearnerRead): Promise<Snapshot> {
  const { graph } = await ctx.graphOf(goal)
  const { evidence, nodesWithCards, states } = read ?? await readLearner(ctx, user)
  let state = states?.get(goal.graphId)
  if (!state) {
    state = deriveLearnerState({ graph, evidence, nodesWithCards, now })
    states?.set(goal.graphId, state)
  }
  const roadmap = buildRoadmap(graph, state, { targetLevel: goal.targetLevel })
  return { user, goal, graph, evidence, state, roadmap, now }
}

/** The active plan's; `not_found` without one. */
export async function snapshot(ctx: ServiceContext, user: UserRow, now: Date): Promise<Snapshot> {
  const goal = await getActiveGoal(ctx.db, user.id)
  if (!goal) throw new ApiError('not_found', 'No active plan')
  return snapshotOf(ctx, user, goal, now)
}

export function learningApi(ctx: ServiceContext): LearningApi {
  async function current(): Promise<Snapshot> {
    return snapshot(ctx, await requireUser(ctx), ctx.clock())
  }

  return {
    async getRoadmap() {
      const now = await current()
      return toRoadmapDTO(now, await journeyClipCounts(ctx.db, now.goal.id))
    },
    async startSession() {
      return startSession(ctx, await current())
    },
    async submitReview(i) {
      return submitReview(ctx, await requireUser(ctx), i)
    },
    async completeNewNode(i) {
      return completeNewNode(ctx, await requireUser(ctx), i)
    },
    async getProgress() {
      return progress(ctx, await current())
    },
  }
}

/** `clips` counts each topic's stored real-video clips; the roadmap offers them only where there are some. */
function toRoadmapDTO({ graph, goal, roadmap }: Snapshot, clips: ReadonlyMap<string, number>): RoadmapDTO {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]))
  const levels = graph.levels.slice(0, graph.levels.indexOf(goal.targetLevel) + 1)
  return {
    targetLevel: goal.targetLevel,
    levels: levels.map((level) => ({
      level,
      nodes: roadmap.filter((e) => e.level === level).flatMap((e) => {
        const node = nodes.get(e.nodeId)
        return node ? [{ ...nodeRef(node), status: e.status, clips: clips.get(node.id) ?? 0, ...(node.support === 'none' && { unsourced: true }) }] : []
      }),
    })),
  }
}
