import { describe, expect, it } from 'vitest'
import seed from '../../seed/tr-cefr.v1.json' with { type: 'json' }
import type { Graph } from '../graph/schema'
import { coreReference, referenceCoverage } from './reference'

const graph = seed as unknown as Graph

describe('coreReference', () => {
  it('A1 is the 31 grammar and pronunciation nodes of the bundled course, with English text', () => {
    const ref = coreReference(graph, 'A1')
    expect(ref).toHaveLength(31)
    for (const r of ref) {
      expect(r.id).toMatch(/^tr\.a1\.(grammar|pronunciation)\./)
      expect(r.title.length).toBeGreaterThan(0)
    }
    expect(ref.map((r) => r.id)).toContain('tr.a1.grammar.vowel-harmony-2way')
  })

  it('is empty for a level the seed does not have', () => {
    expect(coreReference(graph, 'basics')).toEqual([])
  })
})

describe('referenceCoverage', () => {
  it('splits the reference into covered and missing by node id', () => {
    const ref = coreReference(graph, 'A1')
    const nodes = ref.slice(1).map((r) => ({ id: r.id }))
    expect(referenceCoverage(nodes, ref)).toEqual({ covered: ref.slice(1).map((r) => r.id), missing: [ref[0]?.id] })
  })
})
