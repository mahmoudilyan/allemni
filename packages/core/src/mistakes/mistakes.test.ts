import { describe, expect, it } from 'vitest'
import { actionsForMistake, type Mistake } from './mistakes'

const node = 'tr.a1.grammar.vowel-harmony-2way'
const other = 'tr.a1.grammar.vowel-harmony-4way'

function mistake(over: Partial<Mistake>): Mistake {
  return {
    id: 'm1',
    nodeId: node,
    kind: 'missing',
    utterance: 'evler',
    correction: 'evlar',
    source: 'chat',
    at: new Date('2026-11-11T12:00:00Z'),
    ...over,
  }
}

const noCards = () => false
const allCards = () => true

describe('actionsForMistake', () => {
  it('slip does nothing', () => {
    expect(actionsForMistake(mistake({ kind: 'slip' }), noCards)).toEqual([{ kind: 'none' }])
  })

  it('missing creates a card when the node has none', () => {
    expect(actionsForMistake(mistake({ kind: 'missing' }), noCards)).toEqual([
      { kind: 'create_card', nodeId: node, front: 'evler', back: 'evlar' },
    ])
  })

  it('missing boosts the existing card', () => {
    expect(actionsForMistake(mistake({ kind: 'missing' }), allCards)).toEqual([
      { kind: 'boost_card', nodeId: node },
    ])
  })

  it('misconception creates or boosts a card and targets practice', () => {
    expect(actionsForMistake(mistake({ kind: 'misconception' }), noCards)).toEqual([
      { kind: 'create_card', nodeId: node, front: 'evler', back: 'evlar' },
      { kind: 'target_practice', nodeIds: [node] },
    ])
    expect(actionsForMistake(mistake({ kind: 'misconception' }), allCards)).toEqual([
      { kind: 'boost_card', nodeId: node },
      { kind: 'target_practice', nodeIds: [node] },
    ])
  })

  it('confusion with confusedWith creates a card for the main node when it has none', () => {
    expect(
      actionsForMistake(mistake({ kind: 'confusion', confusedWithNodeId: other }), noCards),
    ).toEqual([
      { kind: 'create_card', nodeId: node, front: 'evler', back: 'evlar' },
      { kind: 'target_practice', nodeIds: [node, other] },
      { kind: 'boost_card', nodeId: other },
    ])
  })

  it('confusion with confusedWith boosts both cards when the main node has one', () => {
    expect(
      actionsForMistake(mistake({ kind: 'confusion', confusedWithNodeId: other }), allCards),
    ).toEqual([
      { kind: 'boost_card', nodeId: node },
      { kind: 'target_practice', nodeIds: [node, other] },
      { kind: 'boost_card', nodeId: other },
    ])
  })

  it('confusion without confusedWithNodeId behaves like misconception', () => {
    const confusion = actionsForMistake(mistake({ kind: 'confusion' }), noCards)
    const misconception = actionsForMistake(mistake({ kind: 'misconception' }), noCards)
    expect(confusion).toEqual(misconception)
  })
})
