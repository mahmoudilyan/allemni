import { describe, expect, it } from 'vitest'
import { GraphNodeSchema, type GraphNode } from './schema'
import { validateGraph } from './validate'

const A = 'tr.a1.grammar.a'
const B = 'tr.a1.grammar.b'
const C = 'tr.a1.grammar.c'

function node(id: string, prerequisites: string[] = [], level = 'a1'): GraphNode {
  return {
    id,
    level,
    type: 'grammar',
    knowledgeType: 'concept',
    title: { en: id },
    description: {},
    examples: [],
    items: [{ target: 'ev', gloss: { en: 'house', ar: 'بيت' } }],
    prerequisites,
    canDoRefs: [],
    tasks: [],
    sources: [],
    verified: false,
  }
}

function graph(nodes: GraphNode[]) {
  return { subject: 'turkish', targetLanguage: 'tr', version: 1, levels: ['a1', 'a2'], nodes }
}

function issuesOf(input: unknown) {
  const result = validateGraph(input)
  if (result.ok) throw new Error('expected validation to fail')
  return result.issues
}

describe('validateGraph', () => {
  it('accepts a 3-node DAG', () => {
    const result = validateGraph(graph([node(A), node(B, [A]), node(C, [A, B])]))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.graph.nodes).toHaveLength(3)
  })

  it('rejects duplicate ids', () => {
    expect(issuesOf(graph([node(A), node(A)]))).toContainEqual({ kind: 'duplicate_id', id: A })
  })

  it('rejects ids not matching pattern', () => {
    expect(issuesOf(graph([node('Tr.A1.x')]))).toContainEqual({ kind: 'bad_id', id: 'Tr.A1.x' })
  })

  it('rejects missing prereq', () => {
    expect(issuesOf(graph([node(A, [B])]))).toContainEqual({ kind: 'missing_prereq', id: A, prereq: B })
  })

  it('reports cycle path', () => {
    // a -> b -> c -> a, where "x -> y" means y lists x as a prerequisite.
    const issues = issuesOf(graph([node(A, [C]), node(B, [A]), node(C, [B])]))
    const cycle = issues.find((i) => i.kind === 'cycle')
    if (!cycle || cycle.kind !== 'cycle') throw new Error('expected a cycle issue')
    const { path } = cycle
    expect(path).toHaveLength(4)
    expect(path[0]).toBe(path[3])
    const rotations = [
      [A, B, C],
      [B, C, A],
      [C, A, B],
    ]
    expect(rotations).toContainEqual(path.slice(0, 3))
  })

  it('rejects node whose level is not in graph.levels', () => {
    expect(issuesOf(graph([node(A, [], 'b1')]))).toContainEqual({ kind: 'unknown_level', id: A, level: 'b1' })
  })

  it('collects all issues, not just the first', () => {
    const issues = issuesOf(graph([node(A, [], 'zz'), node(B, ['tr.a1.grammar.missing'])]))
    expect(issues).toHaveLength(2)
  })

  it('accepts a topic-prefixed id and a node that says how it is sourced', () => {
    const topic = { ...node('t3k9qz.a1.concept.goroutines'), support: 'none' as const }
    expect(validateGraph(graph([topic])).ok).toBe(true)
  })
})

describe('GraphNodeSchema support', () => {
  it('is optional, and one of checked, cited or none', () => {
    expect(GraphNodeSchema.safeParse(node(A)).success).toBe(true)
    expect(GraphNodeSchema.safeParse({ ...node(A), support: 'none' }).success).toBe(true)
    expect(GraphNodeSchema.safeParse({ ...node(A), support: 'checked' }).success).toBe(true)
    expect(GraphNodeSchema.safeParse({ ...node(A), support: 'yes' }).success).toBe(false)
  })
})
