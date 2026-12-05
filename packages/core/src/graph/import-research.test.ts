import { describe, expect, it } from 'vitest'
import { GraphImportError, importResearchGraph } from './import-research'
import { validateGraph } from './validate'

// Three nodes copied from research/turkish-graph/graph.json (examples trimmed to two each).
const ALPHABET = {
  id: 'tr.a1.pronunciation.alphabet-letters',
  level: 'A1',
  type: 'pronunciation',
  title: 'Turkish alphabet and letter-sound mapping',
  description: '29 letters, one sound per letter.',
  knowledge_type: 'memory',
  examples: [
    { tr: 'cami', en: 'mosque (c = j, from Arabic جامع)', audio: true },
    { tr: 'çay', en: 'tea', audio: true },
  ],
  prerequisites: [],
  can_do_refs: ['CEFR CV 2020 Phonological control A1'],
  tasks: ['Listen-and-tap: hear 20 words and pick the correct spelling'],
  sources: [
    'Council of Europe (2020) CEFR Companion Volume — https://rm.coe.int/16809ea0d4',
    'pedagogy-standard (unverified)',
  ],
}

const VOWELS = {
  id: 'tr.a1.pronunciation.eight-vowels',
  level: 'A1',
  type: 'pronunciation',
  title: 'The eight vowels (front/back, rounded/unrounded)',
  description: 'Distinguish a e ı i o ö u ü along front/back and rounded/unrounded axes.',
  knowledge_type: 'concept',
  examples: [
    { tr: 'kız / kiz', en: 'girl / (non-word) — ı vs i', audio: true },
    { tr: 'göz / güz', en: 'eye / autumn — ö vs ü', audio: true },
  ],
  prerequisites: ['tr.a1.pronunciation.alphabet-letters'],
  can_do_refs: ['CEFR CV 2020 Phonological control A1 (sound articulation)'],
  tasks: ['Minimal-pair discrimination drill (ı/i, ö/o, ü/u) with spaced repetition'],
  sources: ['pedagogy-standard (unverified)'],
}

const SOFT_G = {
  id: 'tr.a1.pronunciation.soft-g',
  level: 'A1',
  type: 'pronunciation',
  title: 'Yumuşak g (ğ)',
  description: 'ğ is never pronounced as a consonant in standard Istanbul Turkish.',
  knowledge_type: 'concept',
  examples: [
    { tr: 'dağ', en: 'mountain (daa)', audio: true },
    { tr: 'değil', en: 'not (deyil)', audio: true },
  ],
  items: [{ tr: 'öğretmen', en: 'teacher (öö-retmen)' }],
  prerequisites: ['tr.a1.pronunciation.eight-vowels'],
  can_do_refs: ['CEFR CV 2020 Phonological control A1'],
  tasks: ['Shadow 8 ğ-words after native audio; compare waveform length of the vowel'],
  sources: ['pedagogy-standard (unverified)'],
}

function research(nodes: unknown[]) {
  return { language: 'tr', framework: 'CEFR', levels: [{ level: 'A1', node_count: nodes.length }], nodes }
}

const OPTS = { subject: 'turkish', targetLanguage: 'tr', version: 1 }

describe('importResearchGraph', () => {
  it('maps tr/en to target/gloss.en', () => {
    const graph = importResearchGraph(research([ALPHABET, VOWELS, SOFT_G]), OPTS)
    const softG = graph.nodes[2]
    expect(softG?.examples[0]).toEqual({ target: 'dağ', gloss: { en: 'mountain (daa)' }, audio: true })
    expect(softG?.items).toEqual([{ target: 'öğretmen', gloss: { en: 'teacher (öö-retmen)' } }])
    expect(softG?.title).toEqual({ en: 'Yumuşak g (ğ)' })
    expect(softG?.tasks).toEqual([{ en: SOFT_G.tasks[0] }])
    expect(softG?.knowledgeType).toBe('concept')
    expect(softG?.canDoRefs).toEqual(SOFT_G.can_do_refs)
    expect(graph.nodes[0]?.items).toEqual([])
    expect(graph.levels).toEqual(['A1'])
  })

  it('marks every node verified=false', () => {
    const graph = importResearchGraph(research([ALPHABET, VOWELS, SOFT_G]), OPTS)
    expect(graph.nodes.map((n) => n.verified)).toEqual([false, false, false])
  })

  it('output passes validateGraph', () => {
    const graph = importResearchGraph(research([ALPHABET, VOWELS, SOFT_G]), OPTS)
    expect(validateGraph(graph)).toEqual({ ok: true, graph })
    expect(graph).toMatchObject(OPTS)
  })

  it('throws with GraphIssue list on invalid research input', () => {
    const dangling = { ...SOFT_G, prerequisites: ['tr.a1.pronunciation.missing'] }
    const run = () => importResearchGraph(research([ALPHABET, VOWELS, dangling]), OPTS)
    expect(run).toThrow(GraphImportError)
    try {
      run()
    } catch (error) {
      expect((error as GraphImportError).issues).toEqual([
        { kind: 'missing_prereq', id: SOFT_G.id, prereq: 'tr.a1.pronunciation.missing' },
      ])
    }
  })

  it('maps the research alias "procedural" to procedure', () => {
    const graph = importResearchGraph(research([{ ...ALPHABET, knowledge_type: 'procedural' }]), OPTS)
    expect(graph.nodes[0]?.knowledgeType).toBe('procedure')
  })

  it('lowercases ids and prerequisite refs', () => {
    const upper = { ...ALPHABET, id: 'tr.a1.pronunciation.Alphabet-letters' }
    const child = { ...VOWELS, prerequisites: [upper.id] }
    const graph = importResearchGraph(research([upper, child]), OPTS)
    expect(graph.nodes[1]?.prerequisites).toEqual([ALPHABET.id])
  })
})
