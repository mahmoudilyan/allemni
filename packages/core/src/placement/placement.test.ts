import { describe, expect, it } from 'vitest'
import type { Graph, GraphNode } from '../graph/schema'
import { deriveLearnerState } from '../learner/derive'
import { assumeThroughLevel, placementItems, placementOutcome, scorePlacementLevel, type PlacementItem } from './placement'

function node(id: string, level: string, words: [string, string][], prerequisites: string[] = []): GraphNode {
  return {
    id,
    level,
    type: 'vocab_set',
    knowledgeType: 'memory',
    title: { en: id },
    description: {},
    examples: [],
    items: words.map(([target, en]) => ({ target, gloss: { en } })),
    prerequisites,
    canDoRefs: [],
    tasks: [],
    sources: [],
    verified: false,
  }
}

const A1_WORDS: [string, string][] = [
  ['ev', 'house'], ['kitap', 'book'], ['su', 'water'], ['elma', 'apple'], ['kedi', 'cat'], ['köpek', 'dog'],
  ['masa', 'table'], ['kalem', 'pen'], ['İstanbul', 'Istanbul'], ['ışık', 'light'], ['yol', 'road'], ['gün', 'day'],
]
const A1 = A1_WORDS.map((w, i) => node(`tr.a1.vocab_set.w${i}`, 'A1', [w]))
const A2 = A1_WORDS.map(([t, g], i) => node(`tr.a2.vocab_set.w${i}`, 'A2', [[`${t}ler`, `${g}s`]]))
const B1 = [node('tr.b1.vocab_set.w0', 'B1', [['kitaplık', 'bookcase']])]
const EMPTY = { ...node('tr.a1.grammar.no-faces', 'A1', []), type: 'grammar' as const }

const graph: Graph = {
  subject: 'turkish',
  targetLanguage: 'tr',
  version: 1,
  levels: ['A1', 'A2', 'B1'],
  nodes: [...A1, EMPTY, ...A2, ...B1],
}

const levelOf = new Map(graph.nodes.map((n) => [n.id, n.level]))

function answerAll(items: PlacementItem[], right: number): Record<string, string> {
  return Object.fromEntries(items.map((item, i) => [item.id, i < right ? item.answer : 'wrong']))
}

describe('placementItems', () => {
  it('items come from nodes of that level that have items or examples, spread across the level', () => {
    const items = placementItems(graph, 'A1', 'en')
    expect(items).toHaveLength(6)
    for (const item of items) expect(levelOf.get(item.nodeId)).toBe('A1')
    expect(items.map((i) => i.nodeId)).not.toContain(EMPTY.id)
    expect(new Set(items.map((i) => i.nodeId)).size).toBe(6)
    // 12 faced nodes, 6 items: every second node, so the last half of the level is covered too.
    expect(items.map((i) => i.nodeId)).toContain('tr.a1.vocab_set.w10')
  })

  it('recognize items have 4 distinct options including the answer; distractors from the same level', () => {
    const items = placementItems(graph, 'A1', 'en')
    const recognize = items.filter((i) => i.mode === 'recognize')
    expect(recognize.length).toBeGreaterThan(0)
    const a1Glosses = new Set(A1_WORDS.map(([, gloss]) => gloss))
    for (const item of recognize) {
      expect(new Set(item.options)).toHaveProperty('size', 4)
      expect(item.options).toContain(item.answer)
      for (const option of item.options ?? []) expect(a1Glosses.has(option)).toBe(true)
    }
    const produce = items.filter((i) => i.mode === 'produce')
    expect(produce.length).toBeGreaterThan(0)
    for (const item of produce) {
      expect(item.options).toBeUndefined()
      expect(A1_WORDS.find(([target]) => target === item.answer)?.[1]).toBe(item.prompt)
    }
  })

  it('same graph + level gives the same items (deterministic)', () => {
    expect(placementItems(graph, 'A2', 'en')).toEqual(placementItems(graph, 'A2', 'en'))
  })

  it('falls back to the English gloss and reuses nodes when the level is small', () => {
    const items = placementItems(graph, 'B1', 'ar')
    expect(items.length).toBeGreaterThan(0)
    expect(items.every((i) => i.nodeId === 'tr.b1.vocab_set.w0')).toBe(true)
    expect(items[0]?.answer).toBe('bookcase')
  })
})

describe('scorePlacementLevel', () => {
  const istanbul: PlacementItem = { id: 'p1', nodeId: 'n1', level: 'A1', mode: 'produce', prompt: 'Istanbul', answer: 'İstanbul' }
  const light: PlacementItem = { id: 'p2', nodeId: 'n2', level: 'A1', mode: 'produce', prompt: 'light', answer: 'IŞIK' }

  it('produce answers match with Turkish normalization', () => {
    const score = scorePlacementLevel([istanbul, light], { p1: 'istanbul', p2: ' ışık ' })
    expect(score.correct).toBe(2)
    expect(score.passedNodeIds).toEqual(['n1', 'n2'])
  })

  it('inner extra spaces and trailing punctuation still match; Arabic-keyboard input is wrong, never a crash', () => {
    const phrase: PlacementItem = { id: 'p3', nodeId: 'n3', level: 'A1', mode: 'produce', prompt: 'good morning', answer: 'Günaydın' }
    const twoWords: PlacementItem = { id: 'p4', nodeId: 'n4', level: 'A1', mode: 'produce', prompt: 'thank you', answer: 'Teşekkür ederim' }
    expect(scorePlacementLevel([phrase, twoWords], { p3: '  günaydın. ', p4: 'teşekkür    ederim' }).correct).toBe(2)
    // The same keys on an Arabic layout: no match, no assumed node.
    const arabic = scorePlacementLevel([istanbul, phrase], { p1: 'هسفشىلعم', p3: 'لعىشغيهى' })
    expect(arabic).toEqual({ correct: 0, passed: false, passedNodeIds: [] })
  })

  it('a missing answer is wrong', () => {
    expect(scorePlacementLevel([istanbul], {}).correct).toBe(0)
  })

  it('5 of 6 passes, 4 of 6 fails', () => {
    const items = placementItems(graph, 'A1', 'en')
    const five = scorePlacementLevel(items, answerAll(items, 5))
    expect(five).toMatchObject({ correct: 5, passed: true })
    expect(five.passedNodeIds).toEqual(items.slice(0, 5).map((i) => i.nodeId))
    expect(scorePlacementLevel(items, answerAll(items, 4))).toMatchObject({ correct: 4, passed: false })
  })

  it('no items never passes', () => {
    expect(scorePlacementLevel([], {}).passed).toBe(false)
  })
})

describe('placementOutcome', () => {
  const a1Ids = graph.nodes.filter((n) => n.level === 'A1').map((n) => n.id)

  it('all levels failed → assumed is empty, stoppedAt is first level', () => {
    const outcome = placementOutcome(graph, 'B1', [{ level: 'A1', passed: false, passedNodeIds: [] }])
    expect(outcome).toEqual({ assumed: [], stoppedAt: 'A1' })
  })

  it('A1 passed, A2 failed → every A1 node assumed + A2 nodes passed directly; nothing above A2', () => {
    const passedA2 = ['tr.a2.vocab_set.w0', 'tr.a2.vocab_set.w4']
    const outcome = placementOutcome(graph, 'B1', [
      { level: 'A1', passed: true, passedNodeIds: [] },
      { level: 'A2', passed: false, passedNodeIds: passedA2 },
      { level: 'B1', passed: true, passedNodeIds: ['tr.b1.vocab_set.w0'] },
    ])
    expect(outcome.stoppedAt).toBe('A2')
    expect(new Set(outcome.assumed)).toEqual(new Set([...a1Ids, ...passedA2]))
  })

  it('never assumes nodes above the target level even if every level passed', () => {
    const outcome = placementOutcome(graph, 'A1', [
      { level: 'A1', passed: true, passedNodeIds: [] },
      { level: 'A2', passed: true, passedNodeIds: [] },
      { level: 'B1', passed: true, passedNodeIds: [] },
    ])
    expect(outcome).toEqual({ assumed: a1Ids, stoppedAt: null })
  })
})

describe('assumeThroughLevel', () => {
  const NOW = new Date('2026-11-12T09:00:00Z')
  const a1Ids = graph.nodes.filter((n) => n.level === 'A1').map((n) => n.id)
  const fresh = { mastered: new Set<string>(), learning: new Set<string>() }

  it('a fresh learner who knows A1 assumes every A1 node and nothing above', () => {
    expect(assumeThroughLevel(graph, 'A1', fresh)).toEqual(a1Ids)
    expect(assumeThroughLevel(graph, 'A2', fresh)).toEqual(graph.nodes.filter((n) => n.level !== 'B1').map((n) => n.id))
  })

  it('never downgrades: mastered, learning, evidenced and already-assumed nodes are skipped', () => {
    const [mastered = '', learning = '', evidenced = '', assumed = ''] = a1Ids
    const wrong = { id: 'e1', userId: 'u', nodeId: evidenced, source: 'placement' as const, correct: false, checked: true, sessionDay: '2026-11-12', at: NOW }
    const state = deriveLearnerState({ graph, evidence: [wrong], nodesWithCards: new Set([learning]), assumed: new Set([assumed]), now: NOW })
    const result = assumeThroughLevel(graph, 'A1', { ...state, mastered: new Set([...state.mastered, mastered]) })
    expect(result).toEqual(a1Ids.filter((id) => ![mastered, learning, evidenced, assumed].includes(id)))
  })

  it('an unknown level assumes nothing', () => {
    expect(assumeThroughLevel(graph, 'Z9', fresh)).toEqual([])
  })
})
