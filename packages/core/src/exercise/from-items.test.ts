import { describe, expect, it } from 'vitest'
import seed from '../../seed/tr-cefr.v1.json'
import { GraphSchema, type GraphNode } from '../graph/schema'
import { checkExercise } from './check'
import { exercisesFromItems } from './from-items'

const graph = GraphSchema.parse(seed)
const a1 = graph.nodes.filter((n) => n.level === 'A1')
const hasFaces = (n: GraphNode) => n.items.length + n.examples.length > 0
const [food] = a1.filter((n) => n.id === 'tr.a1.vocab_set.food-drink')
if (food === undefined) throw new Error('seed is missing the food-drink node')

describe('exercisesFromItems', () => {
  it('every exercise for every seed A1 node with faces passes checkExercise', () => {
    const withFaces = a1.filter(hasFaces)
    expect(withFaces.length).toBeGreaterThan(0)
    for (const node of withFaces) {
      for (const ex of exercisesFromItems(node, a1, 'en')) {
        expect({ id: ex.id, issues: checkExercise(ex, node) }).toEqual({ id: ex.id, issues: [] })
        expect(ex.nodeId).toBe(node.id)
      }
    }
  })

  it('every seed A1 node with items gets at least one exercise', () => {
    for (const node of a1.filter((n) => n.items.length > 0)) {
      expect({ node: node.id, some: exercisesFromItems(node, a1, 'en').length > 0 }).toEqual({ node: node.id, some: true })
    }
  })

  it('defaults to 3 and honours max', () => {
    expect(exercisesFromItems(food, a1, 'en')).toHaveLength(3)
    expect(exercisesFromItems(food, a1, 'en', 5)).toHaveLength(5)
  })

  it('builds choose (target to gloss) and cloze (example with an item word blanked) exercises', () => {
    const exercises = exercisesFromItems(food, a1, 'en', 10)
    const choose = exercises.find((e) => e.kind === 'choose')
    const cloze = exercises.find((e) => e.kind === 'cloze')
    expect(choose).toMatchObject({ prompt: 'su' })
    if (choose?.kind === 'choose') expect(choose.options[choose.correct]).toBe('water')
    expect(cloze).toMatchObject({ prompt: 'Bir ____ lütfen.', answers: ['su'], sourceQuote: 'Bir su lütfen.' })
  })

  it('is deterministic with unique ids', () => {
    const once = exercisesFromItems(food, a1, 'en', 10)
    expect(exercisesFromItems(food, a1, 'en', 10)).toEqual(once)
    expect(new Set(once.map((e) => e.id)).size).toBe(once.length)
  })

  it('returns nothing for a node without faces', () => {
    expect(exercisesFromItems({ ...food, items: [], examples: [] }, a1, 'en')).toEqual([])
  })
})
