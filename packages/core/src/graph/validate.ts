import { NODE_ID_PATTERN } from '../plans/ids'
import { GraphSchema, type Graph } from './schema'

export { NODE_ID_PATTERN }

export type GraphIssue =
  | { kind: 'schema'; path: string; message: string }
  | { kind: 'duplicate_id'; id: string }
  | { kind: 'bad_id'; id: string }
  | { kind: 'missing_prereq'; id: string; prereq: string }
  | { kind: 'cycle'; path: string[] }
  | { kind: 'unknown_level'; id: string; level: string }

export type GraphValidation = { ok: true; graph: Graph } | { ok: false; issues: GraphIssue[] }

export function validateGraph(input: unknown): GraphValidation {
  const parsed = GraphSchema.safeParse(input)
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (i): GraphIssue => ({ kind: 'schema', path: i.path.join('.'), message: i.message }),
    )
    return { ok: false, issues }
  }

  const graph = parsed.data
  const issues: GraphIssue[] = []
  const levels = new Set(graph.levels)
  const ids = new Set<string>()

  for (const node of graph.nodes) {
    if (ids.has(node.id)) issues.push({ kind: 'duplicate_id', id: node.id })
    ids.add(node.id)
    if (!NODE_ID_PATTERN.test(node.id)) issues.push({ kind: 'bad_id', id: node.id })
    if (!levels.has(node.level)) issues.push({ kind: 'unknown_level', id: node.id, level: node.level })
  }

  for (const node of graph.nodes) {
    for (const prereq of node.prerequisites) {
      if (!ids.has(prereq)) issues.push({ kind: 'missing_prereq', id: node.id, prereq })
    }
  }

  const cycle = findCycle(graph)
  if (cycle) issues.push({ kind: 'cycle', path: cycle })

  return issues.length === 0 ? { ok: true, graph } : { ok: false, issues }
}

const WHITE = 0
const GREY = 1
const BLACK = 2

// Edges run prerequisite -> dependent. Returns the first cycle found as a closed path
// (first id repeated at the end), or null. Iterative DFS, so deep graphs cannot blow the stack.
function findCycle(graph: Graph): string[] | null {
  const dependents = new Map<string, string[]>()
  for (const node of graph.nodes) dependents.set(node.id, [])
  for (const node of graph.nodes) {
    for (const prereq of node.prerequisites) dependents.get(prereq)?.push(node.id)
  }

  const color = new Map<string, number>()
  for (const start of dependents.keys()) {
    if ((color.get(start) ?? WHITE) !== WHITE) continue
    const stack: { id: string; next: number }[] = [{ id: start, next: 0 }]
    color.set(start, GREY)

    for (let frame = stack.at(-1); frame; frame = stack.at(-1)) {
      const child = dependents.get(frame.id)?.[frame.next]
      if (child === undefined) {
        color.set(frame.id, BLACK)
        stack.pop()
        continue
      }
      frame.next++
      const state = color.get(child) ?? WHITE
      if (state === GREY) {
        const from = stack.findIndex((f) => f.id === child)
        return [...stack.slice(from).map((f) => f.id), child]
      }
      if (state === WHITE) {
        color.set(child, GREY)
        stack.push({ id: child, next: 0 })
      }
    }
  }
  return null
}
