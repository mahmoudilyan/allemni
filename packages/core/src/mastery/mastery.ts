import type { GraphNode } from '../graph/schema'

export type EvidenceSource = 'review' | 'exercise' | 'chat' | 'task' | 'placement' | 'quick_check'

export interface Evidence {
  id: string
  nodeId: string
  source: EvidenceSource
  correct: boolean
  checked: boolean
  sessionDay: string
  at: Date
}

const HALF_LIFE_DAYS = 14
const MASTERY_THRESHOLD = 0.85
const MIN_SESSION_DAYS = 2
const MS_PER_DAY = 86_400_000

/** Recency-weighted accuracy over checked evidence, 0..1. Self-reports are ignored. */
export function masteryScore(evidence: Evidence[], now: Date): number {
  let total = 0
  let right = 0
  for (const e of evidence) {
    if (!e.checked) continue
    const ageDays = Math.max(0, (now.getTime() - e.at.getTime()) / MS_PER_DAY)
    const weight = 0.5 ** (ageDays / HALF_LIFE_DAYS)
    total += weight
    if (e.correct) right += weight
  }
  return total === 0 ? 0 : right / total
}

export function isMastered(
  node: Pick<GraphNode, 'id' | 'knowledgeType'>,
  evidence: Evidence[],
  now: Date,
): boolean {
  const checked = evidence.filter((e) => e.checked && e.nodeId === node.id)
  if (node.knowledgeType === 'skill') {
    return checked.some((e) => e.source === 'task' && e.correct)
  }
  const days = new Set(checked.map((e) => e.sessionDay))
  return days.size >= MIN_SESSION_DAYS && masteryScore(checked, now) >= MASTERY_THRESHOLD
}
