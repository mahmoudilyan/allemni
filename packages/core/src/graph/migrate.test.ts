import { describe, expect, it } from 'vitest'
import { diffGraphs } from './migrate'
import type { Graph } from './schema'

const node = (id: string) => ({
  id, level: 'A1', type: 'grammar' as const, knowledgeType: 'concept' as const,
  title: { en: id }, description: {}, examples: [], items: [], prerequisites: [],
  canDoRefs: [], tasks: [], sources: [], verified: true,
})

const graph = (version: number, ids: string[]): Graph => ({
  subject: 'turkish', targetLanguage: 'tr', version, levels: ['A1'], nodes: ids.map(node),
})

const A = 'tr.a1.grammar.a'
const B = 'tr.a1.grammar.b'
const C = 'tr.a1.grammar.c'

describe('diffGraphs', () => {
  it('same ids map to same', () => {
    expect(diffGraphs(graph(1, [A, B]), graph(2, [A, B, C]), {})).toEqual({
      map: { [A]: { kind: 'same' }, [B]: { kind: 'same' } },
      unmapped: [],
    })
  })

  it('missing id without explicit mapping is unmapped', () => {
    expect(diffGraphs(graph(1, [A, B]), graph(2, [A]), {})).toEqual({ map: {}, unmapped: [B] })
  })

  it('explicit mappings fill the gaps', () => {
    const result = diffGraphs(graph(1, [A, B, C]), graph(2, [A]), {
      [B]: { kind: 'merged_into', to: A }, [C]: { kind: 'removed' },
    })
    expect(result).toEqual({
      map: { [A]: { kind: 'same' }, [B]: { kind: 'merged_into', to: A }, [C]: { kind: 'removed' } },
      unmapped: [],
    })
  })

  it('explicit mapping to an id missing from the new graph is unmapped', () => {
    const result = diffGraphs(graph(1, [A, B]), graph(2, [A]), { [B]: { kind: 'renamed', to: C } })
    expect(result).toEqual({ map: {}, unmapped: [B] })
  })
})
