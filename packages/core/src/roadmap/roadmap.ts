import type { Graph, GraphNode } from '../graph/schema'

export type NodeStatus = 'locked' | 'available' | 'learning' | 'mastered'

export interface RoadmapEntry {
  nodeId: string
  status: NodeStatus
  level: string
  /** Longest prerequisite chain below this node within the roadmap (roots are 0). */
  depth: number
}

export interface LearnerState {
  mastered: ReadonlySet<string>
  learning: ReadonlySet<string>
  /** Placed out of: shows as learning and satisfies prerequisites, but is never mastered. */
  assumed?: ReadonlySet<string>
}

const isSkill = (node: GraphNode) => node.type === 'can_do' || node.knowledgeType === 'skill'

/**
 * Topological order (Kahn). Among ready nodes the smallest key wins:
 * level index, then skill/can_do after the rest of its level, then original order.
 * Expects a validated (acyclic) graph.
 */
export function buildRoadmap(graph: Graph, state: LearnerState, goal: { targetLevel: string }): RoadmapEntry[] {
  const levelIndex = new Map(graph.levels.map((level, i) => [level, i]))
  const maxLevel = levelIndex.get(goal.targetLevel)
  if (maxLevel === undefined) throw new Error(`Unknown target level: ${goal.targetLevel}`)

  const nodes = graph.nodes.filter((n) => (levelIndex.get(n.level) ?? Infinity) <= maxLevel)
  const indexOf = new Map(nodes.map((n, i) => [n.id, i]))
  const keys = nodes.map((n, i) => [levelIndex.get(n.level) ?? 0, isSkill(n) ? 1 : 0, i])
  const pending = nodes.map(() => 0)
  const dependants: number[][] = nodes.map(() => [])
  nodes.forEach((n, i) => {
    for (const p of n.prerequisites) {
      const pi = indexOf.get(p)
      if (pi === undefined) continue
      pending[i] = (pending[i] ?? 0) + 1
      dependants[pi]?.push(i)
    }
  })

  const ready = nodes.flatMap((_, i) => (pending[i] === 0 ? [i] : []))
  const depth = new Map<string, number>()
  const roadmap: RoadmapEntry[] = []

  while (ready.length > 0) {
    ready.sort((a, b) => compareKeys(keys[a] ?? [], keys[b] ?? []))
    const i = ready.shift() ?? 0
    const node = nodes[i]
    if (!node) break
    const d = Math.max(-1, ...node.prerequisites.map((p) => depth.get(p) ?? -1)) + 1
    depth.set(node.id, d)
    roadmap.push({ nodeId: node.id, status: statusOf(node, state), level: node.level, depth: d })

    for (const next of dependants[i] ?? []) {
      pending[next] = (pending[next] ?? 0) - 1
      if (pending[next] === 0) ready.push(next)
    }
  }

  if (roadmap.length !== nodes.length) throw new Error('Graph has a cycle; validate it before building a roadmap')
  return roadmap
}

const MAX_STRETCH = 2

/**
 * Up to `n` nodes to introduce: available nodes first, then at most MAX_STRETCH locked
 * nodes whose prerequisites are each mastered, learning, or picked earlier in this call.
 * Without the stretch, a beginner whose graph has one root gets one node a day.
 */
export function introducibleNodes(roadmap: RoadmapEntry[], graph: Graph, n: number): string[] {
  const limit = Math.max(0, n)
  const picked = nextNewNodes(roadmap, limit)
  const started = roadmap.filter((e) => e.status === 'mastered' || e.status === 'learning').map((e) => e.nodeId)
  const ready = new Set([...started, ...picked])
  const prerequisites = new Map(graph.nodes.map((node) => [node.id, node.prerequisites]))
  let stretch = 0
  for (const entry of roadmap) {
    if (picked.length >= limit || stretch >= MAX_STRETCH) break
    if (entry.status !== 'locked') continue
    if (!(prerequisites.get(entry.nodeId) ?? []).every((p) => ready.has(p))) continue
    picked.push(entry.nodeId)
    ready.add(entry.nodeId)
    stretch++
  }
  return picked
}

/** First `n` available nodes in roadmap order. */
export function nextNewNodes(roadmap: RoadmapEntry[], n: number): string[] {
  return roadmap.filter((e) => e.status === 'available').slice(0, Math.max(0, n)).map((e) => e.nodeId)
}

function statusOf(node: GraphNode, state: LearnerState): NodeStatus {
  if (state.mastered.has(node.id)) return 'mastered'
  if (state.learning.has(node.id) || state.assumed?.has(node.id)) return 'learning'
  return node.prerequisites.every((p) => state.mastered.has(p) || state.assumed?.has(p)) ? 'available' : 'locked'
}

function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}
