import { randomUUID } from 'node:crypto'
import { ApiError, type PlacementStepDTO, type QuickCheckResultDTO, type AllemniApi, toPlacementItemDTO } from '@allemni/contract'
import {
  type EvidenceSource,
  type Graph,
  type Locale,
  localDayKey,
  type PlacementItem,
  placementItems,
  type PlacementLevelResult,
  placementOutcome,
  scorePlacementLevel,
} from '@allemni/core'
import { assumeNodes, createCardsForNode, getActiveGoal, recordEvidence, type UserRow } from '@allemni/db'
import type { ServiceContext } from './context'
import { cardFaces, toLocale } from './practice'
import { requireUser } from './user'

type PlacementApi = Pick<AllemniApi, 'startPlacement' | 'answerPlacement' | 'startQuickCheck' | 'answerQuickCheck'>

const QUICK_CHECK_ITEMS = 3
const SPREAD_DAYS = 21
const DAY_MS = 86_400_000

/**
 * One placement in progress. Each answer moves it forward synchronously, before any write, so a
 * repeated or concurrent submit of the same level finds it already moved on and gets `last` back.
 */
interface Placement {
  id: string
  user: UserRow
  graph: Graph
  locale: Locale
  targetLevel: string
  levels: string[]
  index: number
  items: PlacementItem[]
  results: PlacementLevelResult[]
  done: boolean
  last: Promise<PlacementStepDTO> | null
}

interface QuickCheck {
  user: UserRow
  nodeId: string
  items: PlacementItem[]
  result: Promise<QuickCheckResultDTO> | null
}

export function placementApi(ctx: ServiceContext): PlacementApi {
  const placements = new Map<string, Placement>()
  const checks = new Map<string, QuickCheck>()

  /** Moves to the next level that has items; null when none is left. */
  function nextLevel(p: Placement): PlacementStepDTO | null {
    for (p.index += 1; p.index < p.levels.length; p.index += 1) {
      const level = p.levels[p.index] ?? ''
      p.items = placementItems(p.graph, level, p.locale)
      if (p.items.length > 0) {
        return { kind: 'level', placementId: p.id, level, levelIndex: p.index, levelCount: p.levels.length, items: p.items.map(toPlacementItemDTO) }
      }
    }
    p.done = true
    return null
  }

  async function finish(p: Placement): Promise<PlacementStepDTO> {
    const { assumed, stoppedAt } = placementOutcome(p.graph, p.targetLevel, p.results)
    await assumeWithCards(ctx, p.user.id, p.graph, assumed, 'placement')
    return { kind: 'done', placementId: p.id, assumedCount: assumed.length, stoppedAt }
  }

  /**
   * One checked evidence row per item. `onlyRight` drops wrong answers: any evidence makes a node
   * "learning", and a wrong placement answer means the learner has not started it.
   */
  async function recordItems(
    user: UserRow,
    items: PlacementItem[],
    answers: Record<string, string>,
    source: EvidenceSource,
    onlyRight: boolean,
  ): Promise<number> {
    const now = ctx.clock()
    let correct = 0
    for (const item of items) {
      const right = scorePlacementLevel([item], answers).correct === 1
      if (right) correct += 1
      if (onlyRight && !right) continue
      await recordEvidence(ctx.db, {
        id: randomUUID(),
        userId: user.id,
        nodeId: item.nodeId,
        source,
        correct: right,
        checked: true,
        sessionDay: localDayKey(now, user.timeZone),
        at: now,
      })
    }
    return correct
  }

  return {
    async startPlacement() {
      const user = await requireUser(ctx)
      const goal = await getActiveGoal(ctx.db, user.id)
      if (!goal) throw new ApiError('not_found', 'No active plan')
      // A topic plan starts from its first stage; "I know this" quick checks still work.
      if (goal.kind === 'topic') throw new ApiError('invalid_input', 'topic_plan', ['A topic plan has no placement test'])
      const { graph } = await ctx.graph()
      const p: Placement = {
        id: randomUUID(),
        user,
        graph,
        locale: toLocale(user.explanationLocale),
        targetLevel: goal.targetLevel,
        levels: graph.levels.slice(0, graph.levels.indexOf(goal.targetLevel) + 1),
        index: -1,
        items: [],
        results: [],
        done: false,
        last: null,
      }
      placements.set(p.id, p)
      const first = nextLevel(p)
      p.last = first ? Promise.resolve(first) : finish(p)
      return p.last
    },

    async answerPlacement(i) {
      const p = placements.get(i.placementId)
      if (!p) throw new ApiError('not_found', `Placement ${i.placementId} not found`)
      const keys = Object.keys(i.answers)
      const answersEarlierLevel = keys.length > 0 && !p.items.some((item) => keys.includes(item.id))
      if (p.last && (p.done || answersEarlierLevel)) return p.last

      const items = p.items
      const score = scorePlacementLevel(items, i.answers)
      p.results.push({ level: p.levels[p.index] ?? '', passed: score.passed, passedNodeIds: score.passedNodeIds })
      const next = score.passed ? nextLevel(p) : null
      p.done = next === null
      p.last = recordItems(p.user, items, i.answers, 'placement', true).then(() => next ?? finish(p))
      return p.last
    },

    async startQuickCheck(i) {
      const user = await requireUser(ctx)
      const { graph } = await ctx.graph()
      const node = graph.nodes.find((n) => n.id === i.nodeId)
      if (!node) throw new ApiError('not_found', `Node ${i.nodeId} not found`)
      // Items for the whole level, so recognize options draw distractors from the node's neighbours.
      const items = placementItems(graph, node.level, toLocale(user.explanationLocale), QUICK_CHECK_ITEMS * graph.nodes.length)
        .filter((item) => item.nodeId === node.id)
        .slice(0, QUICK_CHECK_ITEMS)
      const checkId = randomUUID()
      checks.set(checkId, { user, nodeId: node.id, items, result: null })
      return { checkId, nodeId: node.id, items: items.map(toPlacementItemDTO) }
    },

    async answerQuickCheck(i) {
      const check = checks.get(i.checkId)
      if (!check) throw new ApiError('not_found', `Quick check ${i.checkId} not found`)
      check.result ??= (async () => {
        const correct = await recordItems(check.user, check.items, i.answers, 'quick_check', false)
        const total = check.items.length
        const assumed = total > 0 && correct === total
        if (assumed) await assumeWithCards(ctx, check.user.id, (await ctx.graph()).graph, [check.nodeId], 'quick_check')
        return { correct, total, assumed }
      })()
      return check.result
    },
  }
}

/** Assumed nodes get their cards too, due spread over three weeks so they come back as light reviews. */
export async function assumeWithCards(
  ctx: ServiceContext,
  userId: string,
  graph: Graph,
  nodeIds: string[],
  source: Extract<EvidenceSource, 'placement' | 'quick_check'> | 'known_level',
): Promise<void> {
  const now = ctx.clock()
  await assumeNodes(ctx.db, { userId, nodeIds, source, now })
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  for (const [i, nodeId] of nodeIds.entries()) {
    const node = byId.get(nodeId)
    if (!node) continue
    const due = new Date(now.getTime() + (i % SPREAD_DAYS) * DAY_MS)
    await createCardsForNode(ctx.db, { userId, nodeId, faces: cardFaces(node), now, due })
  }
}
