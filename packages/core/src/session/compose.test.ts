import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { GraphSchema, type Graph, type GraphNode, type NodeType } from '../graph/schema'
import { buildRoadmap } from '../roadmap/roadmap'
import { composeSession, MAX_TALK_NODES, type SessionStep } from './compose'

function node(id: string, prerequisites: string[] = [], type: NodeType = 'grammar'): GraphNode {
  return {
    id,
    level: id.split('.')[1] ?? 'a1',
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
  return { subject: 'turkish', targetLanguage: 'tr', version: 1, levels: ['a1', 'a2'], nodes }
}

const M = 'tr.a1.grammar.mastered'
const L = 'tr.a1.grammar.learning'
const N1 = 'tr.a1.grammar.new-1'
const N2 = 'tr.a1.grammar.new-2'
const N3 = 'tr.a1.grammar.new-3'
const N4 = 'tr.a1.grammar.new-4'
const N5 = 'tr.a1.grammar.new-5'
const N6 = 'tr.a1.grammar.new-6'
const CAN = 'tr.a1.can_do.greet'
const LOCKED_CAN = 'tr.a1.can_do.order-food'

const full = graph([
  node(M), node(L), node(N1), node(N2), node(N3), node(N4), node(N5), node(N6),
  node(CAN, [], 'can_do'), node(LOCKED_CAN, [N1], 'can_do'),
])
const state = { mastered: new Set([M]), learning: new Set([L]) }
const roadmap = buildRoadmap(full, state, { targetLevel: 'a2' })

function dueCards(n: number) {
  return Array.from({ length: n }, (_, i) => ({ cardId: `card-${i}`, nodeId: M }))
}

function step<K extends SessionStep['kind']>(steps: SessionStep[], kind: K) {
  return steps.find((s): s is Extract<SessionStep, { kind: K }> => s.kind === kind)
}

describe('composeSession', () => {
  it('20 min with 100 due cards and available new nodes caps reviews at 32 cards', () => {
    const plan = composeSession({ minutes: 20, due: dueCards(100), roadmap, weakNodeIds: [L], graph: full })
    expect(plan.empty).toBeNull()
    expect(step(plan.steps, 'reviews')?.cardIds).toHaveLength(32)
    expect(step(plan.steps, 'reviews')?.cardIds[0]).toBe('card-0')
    expect(step(plan.steps, 'new')?.nodeIds).toEqual([N1, N2])
  })

  it('no due cards gives budget to new', () => {
    const plan = composeSession({ minutes: 20, due: [], roadmap, weakNodeIds: [L], graph: full })
    expect(step(plan.steps, 'reviews')).toBeUndefined()
    const fresh = step(plan.steps, 'new')
    expect(fresh?.minutes).toBeGreaterThan(5)
    expect(fresh?.nodeIds).toEqual([N1, N2, N3, N4])
  })

  it('weak nodes drive practice', () => {
    const plan = composeSession({ minutes: 20, due: dueCards(5), roadmap, weakNodeIds: [N3, M, N3], graph: full })
    expect(step(plan.steps, 'practice')?.nodeIds).toEqual([N3, M])
    // No weak nodes: fall back to learning nodes.
    const fallback = composeSession({ minutes: 20, due: dueCards(5), roadmap, weakNodeIds: [], graph: full })
    expect(step(fallback.steps, 'practice')?.nodeIds).toEqual([L])
  })

  it('task picks an available can_do node', () => {
    const plan = composeSession({ minutes: 20, due: dueCards(5), roadmap, weakNodeIds: [], graph: full })
    expect(step(plan.steps, 'task')).toEqual({ kind: 'task', nodeId: CAN, minutes: 3 })
    // Talk uses mastered + learning nodes of the current level.
    expect(step(plan.steps, 'talk')?.nodeIds).toEqual([M, L])
  })

  // startTalk takes at most 8 topics; a learner with 18 mastered A1 topics used to get a talk that could not start.
  it('talk takes at most 8 topics: every learning one, then the latest mastered', () => {
    const mastered = Array.from({ length: 18 }, (_, i) => `tr.a1.grammar.m${i}`)
    const learning = ['tr.a1.grammar.l0', 'tr.a1.grammar.l1']
    const big = graph([...mastered, ...learning].map((id) => node(id)))
    const map = buildRoadmap(big, { mastered: new Set(mastered), learning: new Set(learning) }, { targetLevel: 'a2' })
    const talk = step(composeSession({ minutes: 20, due: dueCards(5), roadmap: map, weakNodeIds: [], graph: big }).steps, 'talk')
    expect(talk?.nodeIds).toHaveLength(MAX_TALK_NODES)
    expect(talk?.nodeIds).toEqual(expect.arrayContaining(learning))
    expect(talk?.nodeIds).toEqual(expect.arrayContaining(mastered.slice(-(MAX_TALK_NODES - learning.length))))
  })

  it('step minutes sum <= input minutes', () => {
    for (const minutes of [1, 3, 7, 10, 13, 20, 25, 45, 60]) {
      for (const due of [dueCards(0), dueCards(3), dueCards(500)]) {
        const plan = composeSession({ minutes, due, roadmap, weakNodeIds: [L], graph: full })
        const total = plan.steps.reduce((sum, s) => sum + s.minutes, 0)
        expect(total).toBeLessThanOrEqual(minutes)
        for (const s of plan.steps) expect(s.minutes).toBeGreaterThan(0)
      }
    }
  })

  it('empty graph returns empty_graph', () => {
    const plan = composeSession({ minutes: 20, due: [], roadmap: [], weakNodeIds: [], graph: graph([]) })
    expect(plan).toEqual({ steps: [], empty: 'empty_graph' })
  })

  it('everything mastered and nothing due returns all_mastered', () => {
    const g = graph([node(M), node(L, [M])])
    const done = buildRoadmap(g, { mastered: new Set([M, L]), learning: new Set() }, { targetLevel: 'a2' })
    expect(composeSession({ minutes: 20, due: [], roadmap: done, weakNodeIds: [], graph: g }))
      .toEqual({ steps: [], empty: 'all_mastered' })
    // Something due: still a review session.
    const plan = composeSession({ minutes: 20, due: dueCards(2), roadmap: done, weakNodeIds: [], graph: g })
    expect(plan.empty).toBeNull()
    expect(step(plan.steps, 'reviews')?.cardIds).toHaveLength(2)
  })

  it('nothing due and nothing available returns nothing_available', () => {
    // N1's prerequisite is outside the graph, so it stays locked.
    const g = graph([node(N1, ['tr.a1.grammar.ghost'])])
    const locked = buildRoadmap(g, { mastered: new Set(), learning: new Set() }, { targetLevel: 'a2' })
    expect(composeSession({ minutes: 20, due: [], roadmap: locked, weakNodeIds: [], graph: g }))
      .toEqual({ steps: [], empty: 'nothing_available' })
  })

  it('never returns a step with empty ids', () => {
    const cases = [
      { due: [], weakNodeIds: [] },
      { due: dueCards(1), weakNodeIds: ['tr.a1.grammar.not-in-graph'] },
      { due: dueCards(200), weakNodeIds: [L] },
    ]
    for (const c of cases) {
      for (const minutes of [1, 20, 60]) {
        const { steps } = composeSession({ minutes, roadmap, graph: full, ...c })
        for (const s of steps) {
          const ids = s.kind === 'reviews' ? s.cardIds : s.kind === 'task' ? [s.nodeId] : s.nodeIds
          expect(ids.length).toBeGreaterThan(0)
        }
      }
    }
  })

  it('defaults to 20 minutes', () => {
    const plan = composeSession({ due: dueCards(100), roadmap, weakNodeIds: [L], graph: full })
    expect(step(plan.steps, 'reviews')?.cardIds).toHaveLength(32)
  })

  it('fresh learner with 20 minutes gets up to 4 new nodes, not one', () => {
    const seed = GraphSchema.parse(JSON.parse(readFileSync(new URL('../../seed/tr-cefr.v1.json', import.meta.url), 'utf8')))
    const fresh = buildRoadmap(seed, { mastered: new Set(), learning: new Set() }, { targetLevel: 'A2' })
    const ids = step(composeSession({ minutes: 20, due: [], roadmap: fresh, weakNodeIds: [], graph: seed }).steps, 'new')?.nodeIds ?? []
    expect(ids.length).toBeGreaterThan(1)
    expect(ids.length).toBeLessThanOrEqual(4)
    expect(ids[0]).toBe('tr.a1.pronunciation.alphabet-letters')
  })

  it('never introduces more than 4 new nodes', () => {
    const plan = composeSession({ minutes: 60, due: [], roadmap, weakNodeIds: [], graph: full })
    expect(step(plan.steps, 'new')?.nodeIds).toHaveLength(4)
  })
})
