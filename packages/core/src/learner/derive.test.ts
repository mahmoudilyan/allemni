import { describe, expect, it } from 'vitest'
import type { Graph, GraphNode } from '../graph/schema'
import type { Evidence } from '../mastery/mastery'
import { deriveLearnerState } from './derive'

const A = 'tr.a1.grammar.a'
const B = 'tr.a1.grammar.b'

function node(id: string): GraphNode {
  return {
    id, level: 'a1', type: 'grammar', knowledgeType: 'concept', title: { en: id }, description: {},
    examples: [], items: [], prerequisites: [], canDoRefs: [], tasks: [], sources: [], verified: true,
  }
}

const graph: Graph = { subject: 'turkish', targetLanguage: 'tr', version: 1, levels: ['a1'], nodes: [node(A), node(B)] }
const now = new Date('2026-11-11T12:00:00Z')
const day1 = new Date('2026-11-09T10:00:00Z')
const day2 = new Date('2026-11-10T10:00:00Z')

let seq = 0
function ev(over: Partial<Evidence>): Evidence {
  seq += 1
  return { id: `e${seq}`, nodeId: A, source: 'review', correct: true, checked: true, sessionDay: '2026-11-09', at: day1, ...over }
}

describe('deriveLearnerState', () => {
  it('node with no cards and no evidence is neither learning nor mastered', () => {
    const state = deriveLearnerState({ graph, evidence: [], nodesWithCards: new Set(), now })
    expect(state.learning.has(A)).toBe(false)
    expect(state.mastered.has(A)).toBe(false)
    expect(state.masteredAt.size).toBe(0)
  })

  it('node with a card is learning', () => {
    const state = deriveLearnerState({ graph, evidence: [], nodesWithCards: new Set([B]), now })
    expect(state.learning.has(B)).toBe(true)
    expect(state.mastered.has(B)).toBe(false)
  })

  it('node mastered on day 2 has masteredAt = day-2 evidence time', () => {
    const evidence = [
      ev({ at: day1, sessionDay: '2026-11-09' }),
      ev({ at: day1, sessionDay: '2026-11-09' }),
      ev({ at: day2, sessionDay: '2026-11-10' }),
      ev({ at: new Date('2026-11-10T11:00:00Z'), sessionDay: '2026-11-10' }),
    ]
    const state = deriveLearnerState({ graph, evidence, nodesWithCards: new Set([A]), now })
    expect(state.mastered.has(A)).toBe(true)
    expect(state.learning.has(A)).toBe(false)
    expect(state.masteredAt.get(A)).toEqual(day2)
  })

  it('self-reported evidence does not master', () => {
    const evidence = [
      ev({ checked: false, at: day1, sessionDay: '2026-11-09' }),
      ev({ checked: false, at: day2, sessionDay: '2026-11-10' }),
    ]
    const state = deriveLearnerState({ graph, evidence, nodesWithCards: new Set(), now })
    expect(state.mastered.has(A)).toBe(false)
    expect(state.learning.has(A)).toBe(true)
    expect(state.masteredAt.has(A)).toBe(false)
  })

  it('passes assumed nodes through, defaulting to none', () => {
    expect(deriveLearnerState({ graph, evidence: [], nodesWithCards: new Set(), now }).assumed).toEqual(new Set())
    const state = deriveLearnerState({ graph, evidence: [], nodesWithCards: new Set(), assumed: new Set([A]), now })
    expect(state.assumed).toEqual(new Set([A]))
    expect(state.mastered.has(A)).toBe(false)
  })
})
