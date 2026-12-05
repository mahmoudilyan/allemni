import { ApiError, type AchievementDTO, type ProgressDTO } from '@allemni/contract'
import { type AchievementKey, evaluateAchievements, type GraphNode, pace, type PaceReport } from '@allemni/core'
import { listAchievements, saveAchievements } from '@allemni/db'
import type { ServiceContext } from './context'
import type { Snapshot } from './learning'

const ACHIEVEMENT_KINDS = ['can_do', 'task_done', 'level_complete'] as const

/** Pace toward the goal's levels. */
export function paceReport({ goal, state, roadmap, now }: Snapshot): PaceReport {
  const inGoal = new Set(roadmap.map((e) => e.nodeId))
  // Mastery outside the goal's levels must not shrink what remains of the goal.
  const masteredAt = [...state.masteredAt].filter(([id]) => inGoal.has(id)).map(([, at]) => at)
  return pace({ goal, inGoalNodeCount: roadmap.length, masteredAt, now })
}

export function toPaceDTO(report: PaceReport): ProgressDTO['pace'] {
  return {
    status: report.status,
    requiredPerWeek: report.requiredPerWeek,
    actualPerWeek: report.actualPerWeek,
    remaining: report.remaining,
    projectedFinish: report.projectedFinish?.toISOString() ?? null,
  }
}

/** Pace toward the goal, plus achievements; newly earned ones are saved here, once. */
export async function progress(ctx: ServiceContext, snap: Snapshot): Promise<ProgressDTO> {
  const { user, graph, evidence, roadmap, now } = snap
  const report = paceReport(snap)

  const already = new Set((await listAchievements(ctx.db, user.id)).map((a) => a.key))
  const newlyUnlocked = evaluateAchievements({ graph, evidence, now, already })
  await saveAchievements(ctx.db, user.id, newlyUnlocked, now)

  const nodes = new Map(graph.nodes.map((n) => [n.id, n]))
  const achievements = (await listAchievements(ctx.db, user.id)).map((a) => toAchievementDTO(a, nodes))
  return {
    pace: toPaceDTO(report),
    mastered: roadmap.filter((e) => e.status === 'mastered').length,
    inGoal: roadmap.length,
    achievements,
    newlyUnlocked,
  }
}

/** The UI formats level_complete ("A1 complete") from ref, so it carries no title. */
function toAchievementDTO(a: { key: AchievementKey; unlockedAt: Date }, nodes: Map<string, GraphNode>): AchievementDTO {
  const kind = ACHIEVEMENT_KINDS.find((k) => a.key.startsWith(`${k}:`))
  if (!kind) throw new ApiError('internal', `Unknown achievement key ${a.key}`)
  const ref = a.key.slice(kind.length + 1)
  return {
    key: a.key,
    kind,
    ref,
    title: kind === 'level_complete' ? null : nodes.get(ref)?.title ?? null,
    unlockedAt: a.unlockedAt.toISOString(),
  }
}
