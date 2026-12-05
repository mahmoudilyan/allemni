import type { Graph } from '../graph/schema'

/** A topic of the bundled course a generated Turkish rung must cover, by reusing its id. */
export interface ReferenceTopic {
  id: string
  title: string
  description: string
}

const CORE_TYPES: ReadonlySet<string> = new Set(['grammar', 'pronunciation'])

/** The seed's grammar and pronunciation nodes of one level (A1: 31): the core a generated Turkish level must have. */
export function coreReference(seed: Graph, level: string): ReferenceTopic[] {
  return seed.nodes
    .filter((n) => n.level === level && CORE_TYPES.has(n.type))
    .map((n) => ({ id: n.id, title: n.title.en ?? '', description: n.description.en ?? '' }))
}

/** Which reference topics the nodes cover, by id, in reference order. */
export function referenceCoverage(nodes: readonly { id: string }[], reference: readonly ReferenceTopic[]): { covered: string[]; missing: string[] } {
  const ids = new Set(nodes.map((n) => n.id))
  const covered: string[] = []
  const missing: string[] = []
  for (const r of reference) (ids.has(r.id) ? covered : missing).push(r.id)
  return { covered, missing }
}
