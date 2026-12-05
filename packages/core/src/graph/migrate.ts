import type { Graph } from './schema'

export type NodeMapping =
  | { kind: 'same' }
  | { kind: 'renamed'; to: string }
  | { kind: 'merged_into'; to: string }
  | { kind: 'removed' }

/** Keyed by old node id. */
export type GraphMigrationMap = Record<string, NodeMapping>

/**
 * Maps every node of `from` onto `to`. Kept ids are `same` unless `explicit` says otherwise.
 * An id that is gone (or explicitly points at an id missing from `to`) and has no valid
 * explicit mapping is `unmapped`; while any are, `map` is empty so the caller must decide.
 */
export function diffGraphs(
  from: Graph,
  to: Graph,
  explicit: GraphMigrationMap,
): { map: GraphMigrationMap; unmapped: string[] } {
  const target = new Set(to.nodes.map((n) => n.id))
  const map: GraphMigrationMap = {}
  const unmapped: string[] = []

  for (const { id } of from.nodes) {
    const mapping: NodeMapping | undefined = explicit[id] ?? (target.has(id) ? { kind: 'same' } : undefined)
    const valid = mapping !== undefined && ('to' in mapping ? target.has(mapping.to) : true)
    if (valid) map[id] = mapping
    else unmapped.push(id)
  }

  return unmapped.length > 0 ? { map: {}, unmapped } : { map, unmapped }
}
