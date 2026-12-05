import type { Graph } from '../graph/schema'
import { introducibleNodes, type RoadmapEntry } from '../roadmap/roadmap'

export type SessionStep =
  | { kind: 'reviews'; cardIds: string[]; minutes: number }
  | { kind: 'new'; nodeIds: string[]; minutes: number }
  | { kind: 'practice'; nodeIds: string[]; minutes: number }
  | { kind: 'talk'; nodeIds: string[]; minutes: number }
  | { kind: 'task'; nodeId: string; minutes: number }

export type EmptyReason = 'all_mastered' | 'nothing_available' | 'empty_graph'

export interface SessionPlan {
  steps: SessionStep[]
  empty: EmptyReason | null
}

export interface SessionInput {
  /** Session length. Defaults to 20. */
  minutes?: number
  /** Already ordered by dueCards. */
  due: { cardId: string; nodeId: string }[]
  roadmap: RoadmapEntry[]
  /** From recent mistakes, most recent first. */
  weakNodeIds: string[]
  graph: Graph
}

export const DEFAULT_SESSION_MINUTES = 20
const MIN_PER_CARD = 0.25
const MIN_PER_NEW_NODE = 2.5
const MAX_NEW_PER_SESSION = 4
const MIN_TASK_MINUTES = 3
const PRACTICE_NODES = 3
/** The most topics one talk covers; the startTalk input schema allows no more. */
export const MAX_TALK_NODES = 8
const SHARE = { reviews: 0.4, new: 0.25, practice: 0.15, talk: 0.15, task: 0.05 }

/**
 * Budget: reviews 40%, new 25%, practice 15%, talk 15%, task 5% (min 3 min).
 * Budget of an empty step flows to reviews, then to new. When the task minimum
 * overshoots the session, talk shrinks first, then practice, then new, then reviews.
 */
export function composeSession(input: SessionInput): SessionPlan {
  const { due, roadmap, graph } = input
  const minutes = input.minutes ?? DEFAULT_SESSION_MINUTES

  if (graph.nodes.length === 0) return { steps: [], empty: 'empty_graph' }
  if (due.length === 0 && roadmap.every((e) => e.status === 'mastered')) return { steps: [], empty: 'all_mastered' }

  const inRoadmap = new Map(roadmap.map((e) => [e.nodeId, e]))
  const learning = roadmap.filter((e) => e.status === 'learning').map((e) => e.nodeId)
  const weak = [...new Set(input.weakNodeIds)].filter((id) => inRoadmap.has(id))
  const practiceIds = (weak.length > 0 ? weak : learning).slice(0, PRACTICE_NODES)
  const talkIds = talkNodes(roadmap)
  const canDo = new Set(graph.nodes.filter((n) => n.type === 'can_do').map((n) => n.id))
  const taskId = roadmap.find((e) => canDo.has(e.nodeId) && (e.status === 'available' || e.status === 'learning'))?.nodeId

  const budget = {
    talk: talkIds.length > 0 ? SHARE.talk * minutes : 0,
    practice: practiceIds.length > 0 ? SHARE.practice * minutes : 0,
    new: SHARE.new * minutes,
    reviews: SHARE.reviews * minutes,
    task: taskId ? Math.min(minutes, Math.max(SHARE.task * minutes, MIN_TASK_MINUTES)) : 0,
  }
  // Positive: budget left by empty steps. Negative: the task minimum overshot.
  let spare = minutes - (budget.talk + budget.practice + budget.new + budget.reviews + budget.task)
  for (const key of ['talk', 'practice', 'new', 'reviews'] as const) {
    if (spare >= 0) break
    const cut = Math.min(budget[key], -spare)
    budget[key] -= cut
    spare += cut
  }

  const reviewBudget = budget.reviews + Math.max(0, spare)
  const cardIds = due.slice(0, Math.floor(reviewBudget / MIN_PER_CARD + 1e-9)).map((d) => d.cardId)
  const reviewMinutes = cardIds.length * MIN_PER_CARD

  const newBudget = budget.new + reviewBudget - reviewMinutes
  const newCount = Math.min(MAX_NEW_PER_SESSION, Math.max(1, Math.floor(newBudget / MIN_PER_NEW_NODE + 1e-9)))
  const newIds = newBudget > 0 ? introducibleNodes(roadmap, graph, newCount) : []
  const newMinutes = Math.min(newBudget, newIds.length * MIN_PER_NEW_NODE)

  const candidates: SessionStep[] = [
    { kind: 'reviews', cardIds, minutes: floor2(reviewMinutes) },
    { kind: 'new', nodeIds: newIds, minutes: floor2(newMinutes) },
    { kind: 'practice', nodeIds: practiceIds, minutes: floor2(budget.practice) },
    { kind: 'talk', nodeIds: talkIds, minutes: floor2(budget.talk) },
  ]
  if (taskId) candidates.push({ kind: 'task', nodeId: taskId, minutes: floor2(budget.task) })
  const steps = candidates.filter((s) => s.minutes > 0 && idsOf(s).length > 0)

  return { steps, empty: steps.length === 0 ? 'nothing_available' : null }
}

function idsOf(step: SessionStep): string[] {
  if (step.kind === 'reviews') return step.cardIds
  if (step.kind === 'task') return [step.nodeId]
  return step.nodeIds
}

/**
 * Mastered + learning nodes of the current level (the first level with unmastered work), at most
 * MAX_TALK_NODES: every learning one first, then the mastered ones closest to it, in roadmap order.
 */
function talkNodes(roadmap: RoadmapEntry[]): string[] {
  const level = (roadmap.find((e) => e.status !== 'mastered') ?? roadmap.at(-1))?.level
  const inLevel = roadmap.filter((e) => e.level === level && (e.status === 'mastered' || e.status === 'learning'))
  const learning = inLevel.filter((e) => e.status === 'learning').slice(0, MAX_TALK_NODES)
  const room = MAX_TALK_NODES - learning.length
  const mastered = room > 0 ? inLevel.filter((e) => e.status === 'mastered').slice(-room) : []
  const keep = new Set([...learning, ...mastered])
  return inLevel.filter((e) => keep.has(e)).map((e) => e.nodeId)
}

/** Round down to 0.01 so float noise can never push the total above the session length. */
function floor2(x: number): number {
  return Math.floor(x * 100 + 1e-6) / 100
}
