import type { Graph, GraphNode } from '../graph/schema'
import { type Evidence, isMastered } from '../mastery/mastery'
import type { LearnerState } from '../roadmap/roadmap'

/**
 * Learner state from raw evidence plus the nodes placement assumed. masteredAt is set only for nodes mastered now:
 * the time of the earliest evidence at which the evidence so far already met mastery.
 */
export function deriveLearnerState(input: {
  graph: Graph
  evidence: Evidence[]
  nodesWithCards: ReadonlySet<string>
  assumed?: ReadonlySet<string>
  now: Date
}): LearnerState & { assumed: ReadonlySet<string>; masteredAt: Map<string, Date> } {
  const byNode = new Map<string, Evidence[]>()
  for (const e of input.evidence) {
    const list = byNode.get(e.nodeId)
    if (list) list.push(e)
    else byNode.set(e.nodeId, [e])
  }
  const mastered = new Set<string>()
  const learning = new Set<string>()
  const masteredAt = new Map<string, Date>()

  for (const node of input.graph.nodes) {
    const evidence = byNode.get(node.id) ?? []
    if (isMastered(node, evidence, input.now)) {
      mastered.add(node.id)
      const at = firstMasteredAt(node, evidence)
      if (at) masteredAt.set(node.id, at)
    } else if (evidence.length > 0 || input.nodesWithCards.has(node.id)) {
      learning.add(node.id)
    }
  }
  return { mastered, learning, assumed: input.assumed ?? new Set(), masteredAt }
}

function firstMasteredAt(node: GraphNode, evidence: Evidence[]): Date | undefined {
  const sorted = [...evidence].sort((a, b) => a.at.getTime() - b.at.getTime())
  return sorted.find((e) => isMastered(node, sorted.filter((x) => x.at <= e.at), e.at))?.at
}
