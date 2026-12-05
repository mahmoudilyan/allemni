import { describe, expect, it } from 'vitest'
import seed from '../../seed/tr-cefr.v1.json' with { type: 'json' }
import type { Graph, GraphNode } from '../graph/schema'
import { validateGraph } from '../graph/validate'
import { assembleRung, cleanCap, pruneEdges, safeUrl, type PlanSource, type RungDraft } from './assemble'
import { topicPrefix } from './ids'
import { coreReference } from './reference'

const graph = seed as unknown as Graph

function draft(slug: string, over: Partial<RungDraft> = {}): RungDraft {
  return {
    slug,
    type: 'grammar',
    knowledgeType: 'concept',
    title: { en: `Title ${slug}` },
    description: { en: `About ${slug}` },
    examples: [{ target: 'der Hund', gloss: 'the dog' }],
    items: [],
    prerequisites: [],
    canDo: [],
    tasks: [],
    sourceIds: [],
    ...over,
  }
}

const SOURCES: PlanSource[] = [
  { id: 's1', title: 'CEFR Companion Volume', publisher: 'Council of Europe', url: 'https://rm.coe.int/x', kind: 'framework', checked: true },
  { id: 's2', title: 'Profile deutsch', publisher: null, url: null, kind: 'syllabus', checked: false },
]

const base = { kind: 'language' as const, prefix: 'de', level: 'A1', locale: 'en' as const, earlier: [], sources: SOURCES, reference: [] }

describe('assembleRung', () => {
  it('gives code-made ids, resolves slugs, maps sources and derives support', () => {
    const { nodes, issues } = assembleRung({
      ...base,
      drafts: [
        draft('Articles', { sourceIds: ['s1', 's2'] }),
        draft('noun-gender', { prerequisites: ['Articles', 'nowhere'], sourceIds: ['s2'] }),
        draft('greetings', { type: 'phrase_set', knowledgeType: 'memory' }),
      ],
    })
    expect(nodes.map((n) => n.id)).toEqual(['de.a1.grammar.articles', 'de.a1.grammar.noun-gender', 'de.a1.phrase_set.greetings'])
    expect(nodes.map((n) => n.support)).toEqual(['checked', 'cited', 'none'])
    expect(nodes[0]?.sources).toEqual(['CEFR Companion Volume (Council of Europe) https://rm.coe.int/x', 'Profile deutsch'])
    expect(nodes[1]?.prerequisites).toEqual(['de.a1.grammar.articles'])
    expect(issues).toContainEqual({ kind: 'unknown_prereq', slug: 'noun-gender', prereq: 'nowhere' })
    expect(nodes.every((n) => n.verified === false)).toBe(true)
  })

  it('suffixes repeated ids with -2, -3', () => {
    const { nodes } = assembleRung({ ...base, drafts: [draft('cases'), draft('Cases'), draft('cases!')] })
    expect(nodes.map((n) => n.id)).toEqual(['de.a1.grammar.cases', 'de.a1.grammar.cases-2', 'de.a1.grammar.cases-3'])
  })

  it('cleans and caps text; examples get audio only for languages', () => {
    const long = 'x'.repeat(1000)
    const { nodes } = assembleRung({
      ...base,
      locale: 'ar',
      drafts: [
        draft('a', {
          title: { en: `Bad‮ title\n${long}`, local: 'عنوان' },
          description: { en: long },
          examples: Array.from({ length: 9 }, () => ({ target: long, gloss: 'g' })),
          items: Array.from({ length: 30 }, () => ({ target: 't', gloss: 'g' })),
          tasks: [{ en: long, local: 'مهمة' }, { en: 'b' }, { en: 'c' }],
          canDo: ['1', '2', '3', '4'],
        }),
      ],
    })
    const n = nodes[0] as GraphNode
    expect([...(n.title.en ?? '')]).toHaveLength(80)
    expect(n.title.en?.startsWith('Bad title x')).toBe(true)
    expect(n.title.ar).toBe('عنوان')
    expect([...(n.description.en ?? '')]).toHaveLength(600)
    expect(n.examples).toHaveLength(4)
    expect([...(n.examples[0]?.target ?? '')]).toHaveLength(200)
    expect(n.examples[0]?.audio).toBe(true)
    expect(n.items).toHaveLength(20)
    expect(n.tasks).toHaveLength(2)
    expect(n.tasks[0]?.ar).toBe('مهمة')
    expect(n.canDoRefs).toHaveLength(3)

    const topic = assembleRung({ ...base, kind: 'topic', prefix: topicPrefix('g1'), level: 'basics', drafts: [draft('channels', { type: 'concept' })] })
    expect(topic.nodes[0]?.examples[0]).toEqual({ target: 'der Hund', gloss: { en: 'the dog' } })
    expect(topic.nodes[0]?.id.startsWith(`${topicPrefix('g1')}.basics.concept.`)).toBe(true)
  })

  it('drops a node whose type is not of its kind', () => {
    const { nodes, issues } = assembleRung({ ...base, kind: 'topic', prefix: 'tabcde', level: 'core', drafts: [draft('x')] })
    expect(nodes).toEqual([])
    expect(issues).toEqual([{ kind: 'wrong_type', slug: 'x', type: 'grammar' }])
  })

  it('the rung plus earlier rungs pass validateGraph, cycles broken', () => {
    const a1 = assembleRung({ ...base, drafts: [draft('articles'), draft('sein')] }).nodes
    const a2 = assembleRung({
      ...base,
      level: 'A2',
      earlier: a1,
      drafts: [draft('dativ', { prerequisites: ['de.a1.grammar.articles', 'perfekt'] }), draft('perfekt', { prerequisites: ['dativ', 'de.a1.grammar.sein'] })],
    })
    expect(a2.issues.some((i) => i.kind === 'cycle')).toBe(true)
    const v = validateGraph({ subject: 'gen-x', targetLanguage: 'de', version: 1, levels: ['A1', 'A2'], nodes: [...a1, ...a2.nodes] })
    expect(v.ok).toBe(true)
  })
})

describe('assembleRung, Turkish reference', () => {
  const reference = coreReference(graph, 'A1')
  const reserved = graph.nodes.map((n) => n.id)
  const tr = { ...base, prefix: 'tr', reference, reserved }

  it('reuses a reference id of the same level and type', () => {
    const { nodes } = assembleRung({ ...tr, drafts: [draft('harmony', { reuseId: 'tr.a1.grammar.vowel-harmony-2way' })] })
    expect(nodes[0]?.id).toBe('tr.a1.grammar.vowel-harmony-2way')
  })

  it('an A2 seed id on an A1 node is not reused: the node keeps its own id (reuse_mismatch)', () => {
    const a2 = graph.nodes.find((n) => n.level === 'A2' && n.type === 'grammar')?.id ?? ''
    const { nodes, issues } = assembleRung({ ...tr, drafts: [draft('my-topic', { reuseId: a2 })] })
    expect(nodes[0]?.id).toBe('tr.a1.grammar.my-topic')
    expect(issues).toContainEqual({ kind: 'reuse_mismatch', slug: 'my-topic', reuseId: a2 })
  })

  it('a reference id with another type is not reused', () => {
    const { nodes, issues } = assembleRung({ ...tr, drafts: [draft('harmony', { type: 'pronunciation', reuseId: 'tr.a1.grammar.vowel-harmony-2way' })] })
    expect(nodes[0]?.id).toBe('tr.a1.pronunciation.harmony')
    expect(issues[0]?.kind).toBe('reuse_mismatch')
  })

  it('a new node whose id would equal a seed id is renamed -2, never merged', () => {
    const { nodes, issues } = assembleRung({ ...tr, drafts: [draft('vowel-harmony-2way')] })
    expect(nodes[0]?.id).toBe('tr.a1.grammar.vowel-harmony-2way-2')
    expect(issues).toContainEqual({ kind: 'renamed', slug: 'vowel-harmony-2way', id: 'tr.a1.grammar.vowel-harmony-2way-2' })
  })
})

describe('helpers', () => {
  it('safeUrl keeps https only, up to 500 characters', () => {
    expect(safeUrl('https://a.example/x')).toBe('https://a.example/x')
    expect(safeUrl('http://a.example/x')).toBeNull()
    expect(safeUrl('javascript:alert(1)')).toBeNull()
    expect(safeUrl(`https://a.example/${'x'.repeat(500)}`)).toBeNull()
    expect(safeUrl(null)).toBeNull()
  })

  it('cleanCap strips bidi and control characters', () => {
    expect(cleanCap('a‮b\u0007c  d', 10)).toBe('abc d')
    expect(cleanCap('abcdef', 4)).toBe('abc…')
  })

  it('pruneEdges drops unknown and self prerequisites', () => {
    const n = assembleRung({ ...base, drafts: [draft('a')] }).nodes[0] as GraphNode
    const out = pruneEdges([{ ...n, prerequisites: [n.id, 'de.a1.grammar.gone'] }], [])
    expect(out.nodes[0]?.prerequisites).toEqual([])
    expect(out.issues).toHaveLength(2)
  })
})
