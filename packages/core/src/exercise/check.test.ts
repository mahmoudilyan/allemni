import { describe, expect, it } from 'vitest'
import type { GraphNode } from '../graph/schema'
import { checkExercise } from './check'
import { ExerciseSchema, type Exercise } from './schema'

const node: GraphNode = {
  id: 'tr.a1.vocab_set.food-drink',
  level: 'A1',
  type: 'vocab_set',
  knowledgeType: 'memory',
  title: { en: 'Food and drink' },
  description: { en: 'Everyday food words for the café and the market.' },
  examples: [
    { target: 'Bir su lütfen.', gloss: { en: 'A water, please.' } },
    { target: 'Kahvaltıda peynir ve zeytin yiyorum.', gloss: { en: 'I eat cheese and olives at breakfast.' } },
  ],
  items: [
    { target: 'su', gloss: { en: 'water' } },
    { target: 'çay', gloss: { en: 'tea' } },
    { target: 'kahve', gloss: { en: 'coffee' } },
    { target: 'ekmek', gloss: { en: 'bread' } },
  ],
  prerequisites: [],
  canDoRefs: [],
  tasks: [],
  sources: [],
  verified: true,
}

const cloze: Exercise = {
  id: 'e1',
  nodeId: node.id,
  kind: 'cloze',
  prompt: 'Bir ____ lütfen.',
  answers: ['su'],
  hint: { en: 'A water, please.' },
  sourceQuote: 'Bir su lütfen.',
}

const choose: Exercise = {
  id: 'e2',
  nodeId: node.id,
  kind: 'choose',
  prompt: 'çay',
  options: ['water', 'tea', 'coffee', 'bread'],
  correct: 1,
  sourceQuote: 'çay',
}

const reorder: Exercise = {
  id: 'e3',
  nodeId: node.id,
  kind: 'reorder',
  tokens: ['lütfen.', 'Bir', 'su'],
  answer: 'Bir su lütfen.',
  sourceQuote: 'Bir su lütfen.',
}

const translate: Exercise = {
  id: 'e4',
  nodeId: node.id,
  kind: 'translate',
  prompt: { en: 'A water, please.' },
  answers: ['Bir su lütfen.'],
  sourceQuote: 'Bir su lütfen.',
}

describe('checkExercise', () => {
  it('accepts well-formed exercises of every kind', () => {
    for (const ex of [cloze, choose, reorder, translate]) expect(checkExercise(ex, node)).toEqual([])
  })

  it('cloze needs exactly one blank', () => {
    expect(checkExercise({ ...cloze, prompt: 'Bir su lütfen.' }, node)).toContain('cloze_needs_one_blank')
    expect(checkExercise({ ...cloze, prompt: '____ ____ lütfen.' }, node)).toContain('cloze_needs_one_blank')
  })

  it('rejects a correct option over 1.5x the mean length of the others', () => {
    const giveaway: Exercise = { ...choose, options: ['tea', 'a hot drink made from leaves', 'milk', 'salt'] }
    expect(checkExercise(giveaway, node)).toContain('correct_option_too_long')
  })

  it('rejects duplicate options after normalization', () => {
    expect(checkExercise({ ...choose, options: ['water', 'tea', 'Tea.', 'bread'] }, node)).toContain('duplicate_options')
  })

  it('rejects a blank correct option', () => {
    expect(checkExercise({ ...choose, options: ['water', ' ', 'coffee', 'bread'] }, node)).toContain('answer_not_in_options')
  })

  it('requires the source quote to appear in the node text, after normalization', () => {
    expect(checkExercise({ ...cloze, sourceQuote: 'bir su LÜTFEN' }, node)).toEqual([])
    expect(checkExercise({ ...cloze, sourceQuote: 'İki çay lütfen.' }, node)).toContain('quote_not_in_node')
    expect(checkExercise({ ...cloze, sourceQuote: '' }, node)).toContain('quote_not_in_node')
  })

  it('accepts quotes from the description and glosses', () => {
    expect(checkExercise({ ...choose, sourceQuote: 'everyday food words' }, node)).toEqual([])
    expect(checkExercise({ ...choose, sourceQuote: 'cheese and olives' }, node)).toEqual([])
  })

  it('cloze answers must be inside the source quote', () => {
    expect(checkExercise({ ...cloze, answers: ['çay'] }, node)).toContain('answer_not_supported_by_quote')
  })

  it('reorder tokens must be the answer tokens as a multiset', () => {
    expect(checkExercise({ ...reorder, tokens: ['Bir', 'su'] }, node)).toContain('reorder_tokens_mismatch')
    expect(checkExercise({ ...reorder, tokens: ['Bir', 'su', 'su', 'lütfen.'] }, node)).toContain('reorder_tokens_mismatch')
  })

  it('flags empty answers', () => {
    expect(checkExercise({ ...cloze, answers: [] }, node)).toContain('empty_answers')
    expect(checkExercise({ ...translate, answers: ['  '] }, node)).toContain('empty_answers')
  })
})

describe('ExerciseSchema', () => {
  it('parses each kind', () => {
    for (const ex of [cloze, choose, reorder, translate]) expect(ExerciseSchema.parse(ex)).toEqual(ex)
  })

  it('is strict and checks the choose shape', () => {
    expect(ExerciseSchema.safeParse({ ...cloze, extra: 1 }).success).toBe(false)
    expect(ExerciseSchema.safeParse({ ...choose, options: ['a', 'b', 'c'] }).success).toBe(false)
    expect(ExerciseSchema.safeParse({ ...choose, correct: 4 }).success).toBe(false)
  })
})
