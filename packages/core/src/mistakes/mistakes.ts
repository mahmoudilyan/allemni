import type { EvidenceSource } from '../mastery/mastery'

export type MistakeKind = 'misconception' | 'missing' | 'confusion' | 'slip'

export interface Mistake {
  id: string
  nodeId: string
  kind: MistakeKind
  utterance: string
  correction: string
  confusedWithNodeId?: string
  source: EvidenceSource
  at: Date
}

export type MistakeAction =
  | { kind: 'create_card'; nodeId: string; front: string; back: string }
  | { kind: 'boost_card'; nodeId: string }
  | { kind: 'target_practice'; nodeIds: string[] }
  | { kind: 'none' }

/** Every non-slip mistake creates or boosts a card; misconceptions and confusions also target practice. */
export function actionsForMistake(
  m: Mistake,
  hasCardForNode: (nodeId: string) => boolean,
): MistakeAction[] {
  const cardFor = (): MistakeAction =>
    hasCardForNode(m.nodeId)
      ? { kind: 'boost_card', nodeId: m.nodeId }
      : { kind: 'create_card', nodeId: m.nodeId, front: m.utterance, back: m.correction }

  switch (m.kind) {
    case 'slip':
      return [{ kind: 'none' }]
    case 'missing':
      return [cardFor()]
    case 'confusion':
      if (m.confusedWithNodeId !== undefined) {
        return [
          cardFor(),
          { kind: 'target_practice', nodeIds: [m.nodeId, m.confusedWithNodeId] },
          { kind: 'boost_card', nodeId: m.confusedWithNodeId },
        ]
      }
      return [cardFor(), { kind: 'target_practice', nodeIds: [m.nodeId] }]
    case 'misconception':
      return [cardFor(), { kind: 'target_practice', nodeIds: [m.nodeId] }]
  }
}
