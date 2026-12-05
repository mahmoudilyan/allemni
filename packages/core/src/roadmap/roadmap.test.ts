import { describe, expect, it } from 'vitest'
import type { Graph, GraphNode, NodeType } from '../graph/schema'
import { buildRoadmap, introducibleNodes, nextNewNodes } from './roadmap'

function node(id: string, prerequisites: string[] = [], level = 'a1', type: NodeType = 'grammar'): GraphNode {
  return {
    id,
    level,
    type,
    knowledgeType: type === 'can_do' ? 'skill' : 'concept',
    title: { en: id },
    description: {},
    examples: [],
    items: [],
    prerequisites,
    canDoRefs: [],
    tasks: [],
    sources: [],
    verified: false,
  }
}

function graph(nodes: GraphNode[]): Graph {
  return { subject: 'turkish', targetLanguage: 'tr', version: 1, levels: ['a1', 'a2', 'b1'], nodes }
}

const A = 'tr.a1.grammar.a'
const B = 'tr.a1.grammar.b'
const C = 'tr.a1.grammar.c'
const D = 'tr.a2.grammar.d'
const E = 'tr.b1.grammar.e'

const none = { mastered: new Set<string>(), learning: new Set<string>() }
const toA2 = { targetLevel: 'a2' }

function statusOf(entries: ReturnType<typeof buildRoadmap>, id: string) {
  return entries.find((e) => e.nodeId === id)?.status
}

describe('buildRoadmap', () => {
  it('node with unmastered prereq is locked', () => {
    const roadmap = buildRoadmap(graph([node(A), node(B, [A])]), none, toA2)
    expect(statusOf(roadmap, B)).toBe('locked')
    expect(statusOf(roadmap, A)).toBe('available')
  })

  it('node with all prereqs mastered is available', () => {
    const g = graph([node(A), node(B), node(C, [A, B])])
    const roadmap = buildRoadmap(g, { mastered: new Set([A, B]), learning: new Set() }, toA2)
    expect(statusOf(roadmap, C)).toBe('available')
    expect(statusOf(roadmap, A)).toBe('mastered')
  })

  it('excludes levels above goal', () => {
    const g = graph([node(A), node(D, [A], 'a2'), node(E, [D], 'b1')])
    const ids = buildRoadmap(g, none, toA2).map((e) => e.nodeId)
    expect(ids).toEqual([A, D])
  })

  it('order respects prerequisites', () => {
    // Listed dependants-first on purpose, across levels.
    const g = graph([node(D, [C], 'a2'), node(C, [B]), node(B, [A]), node(A)])
    const roadmap = buildRoadmap(g, none, toA2)
    const index = new Map(roadmap.map((e, i) => [e.nodeId, i]))
    for (const n of g.nodes) {
      for (const p of n.prerequisites) expect(index.get(p) ?? -1).toBeLessThan(index.get(n.id) ?? -1)
    }
    expect(roadmap.map((e) => e.depth)).toEqual([0, 1, 2, 3])
  })
})

describe('nextNewNodes', () => {
  it('nextNewNodes skips learning and mastered', () => {
    const g = graph([node(A), node(B), node(C), node(D, [], 'a2')])
    const roadmap = buildRoadmap(g, { mastered: new Set([A]), learning: new Set([B]) }, toA2)
    expect(nextNewNodes(roadmap, 5)).toEqual([C, D])
    expect(nextNewNodes(roadmap, 1)).toEqual([C])
  })

  it('nextNewNodes returns [] when everything mastered', () => {
    const g = graph([node(A), node(B, [A])])
    const roadmap = buildRoadmap(g, { mastered: new Set([A, B]), learning: new Set() }, toA2)
    expect(nextNewNodes(roadmap, 3)).toEqual([])
  })

  it('puts can_do nodes after grammar/vocab of the same level', () => {
    const CAN = 'tr.a1.can_do.greet'
    const g = graph([node(CAN, [], 'a1', 'can_do'), node(A), node(D, [], 'a2')])
    expect(nextNewNodes(buildRoadmap(g, none, toA2), 3)).toEqual([A, CAN, D])
  })
})

describe('assumed nodes', () => {
  const assumedA = { mastered: new Set<string>(), learning: new Set<string>(), assumed: new Set([A]) }

  it('assumed node shows learning and unlocks its dependants', () => {
    const roadmap = buildRoadmap(graph([node(A), node(B, [A])]), assumedA, toA2)
    expect(statusOf(roadmap, A)).toBe('learning')
    expect(statusOf(roadmap, B)).toBe('available')
  })

  it('assumed node is not mastered', () => {
    const roadmap = buildRoadmap(graph([node(A), node(B, [A])]), assumedA, toA2)
    expect(roadmap.some((e) => e.status === 'mastered')).toBe(false)
  })
})

describe('introducibleNodes', () => {
  it('introducibleNodes: available nodes first, then nodes whose prerequisites are all learning-or-better, max n', () => {
    // A available; B needs A (chosen); C needs B (chosen); D needs L (learning); E needs C: over the stretch cap.
    const L = 'tr.a1.grammar.l'
    const g = graph([node(A), node(L), node(B, [A]), node(C, [B]), node(D, [L], 'a2'), node(E, [C], 'a2')])
    const roadmap = buildRoadmap(g, { mastered: new Set(), learning: new Set([L]) }, { targetLevel: 'b1' })
    expect(introducibleNodes(roadmap, g, 10)).toEqual([A, B, C])
    expect(introducibleNodes(roadmap, g, 2)).toEqual([A, B])
    expect(introducibleNodes(roadmap, g, 0)).toEqual([])
  })

  it('introducibleNodes never returns a node with a locked prerequisite', () => {
    const X = 'tr.a1.grammar.x'
    // B needs X, which is locked behind a prerequisite outside the graph.
    const g = graph([node(A), node(X, ['tr.a1.grammar.ghost']), node(B, [A, X]), node(C, [A])])
    const roadmap = buildRoadmap(g, none, toA2)
    const picked = introducibleNodes(roadmap, g, 10)
    expect(picked).toEqual([A, C])
    expect(picked).not.toContain(B)
  })
})
