import type { Graph } from '../graph/schema'
import { type Evidence, isMastered } from '../mastery/mastery'

export type AchievementKey = `can_do:${string}` | `level_complete:${string}` | `task_done:${string}`

/** Evidence-based achievements only (no streaks). Returns newly unlocked keys. */
export function evaluateAchievements(input: {
  graph: Graph
  evidence: Evidence[]
  now: Date
  already: ReadonlySet<AchievementKey>
}): AchievementKey[] {
  const { graph, evidence, now, already } = input
  const unlocked: AchievementKey[] = []

  for (const node of graph.nodes) {
    if (evidence.some((e) => e.nodeId === node.id && e.source === 'task' && e.checked && e.correct)) {
      unlocked.push(`task_done:${node.id}`)
    }
  }

  const masteredCanDo = new Set(
    graph.nodes.filter((n) => n.type === 'can_do' && isMastered(n, evidence, now)).map((n) => n.id),
  )
  for (const id of masteredCanDo) unlocked.push(`can_do:${id}`)

  for (const level of graph.levels) {
    const canDos = graph.nodes.filter((n) => n.type === 'can_do' && n.level === level)
    // A level with no can_do nodes has nothing to complete.
    if (canDos.length > 0 && canDos.every((n) => masteredCanDo.has(n.id))) {
      unlocked.push(`level_complete:${level}`)
    }
  }

  return unlocked.filter((key) => !already.has(key))
}
