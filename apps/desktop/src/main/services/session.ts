import {
  ApiError,
  type CompleteNewNodeInput,
  type NodeRefDTO,
  type ReviewCardDTO,
  type SessionDTO,
  type StepDTO,
  type SubmitReviewInput,
} from '@allemni/contract'
import { composeSession, interleaveByTopic, localDayKey, reviewMode, seededRandom, type Graph, type GraphNode, type LearnText, type Locale, LOCALES, type Localized, type SessionPlan, type SessionStep } from '@allemni/core'
import { createCardsForNode, getCards, listDue, recentMistakeNodeIds, recordReview, type UserRow } from '@allemni/db'
import type { ServiceContext } from './context'
import type { Snapshot } from './learning'

const WEAK_WINDOW_MS = 14 * 86_400_000
const MAX_DUE = 200
const MAX_WEAK_NODES = 10

/** What a card made from a node's item or example stores. */
interface Face {
  front: { target: string; audio: boolean }
  back: { gloss: Localized }
}

type StoredCard = Awaited<ReturnType<typeof getCards>>[number]

export function nodeRef(node: GraphNode): NodeRefDTO {
  return { nodeId: node.id, title: node.title, type: node.type, level: node.level, verified: node.verified }
}

/** The session plan at the snapshot's instant. Pre-generation plans tomorrow's with the same rules. */
export async function planSession(ctx: ServiceContext, snap: Snapshot): Promise<SessionPlan> {
  const { user, goal, graph, roadmap, now } = snap
  // Cards and mistakes belong to the learner; a session only uses those of the active plan's graph.
  const nodeIds = graph.nodes.map((n) => n.id)
  return composeSession({
    minutes: goal.minutesPerDay,
    due: await listDue(ctx.db, user.id, now, MAX_DUE, nodeIds),
    roadmap,
    weakNodeIds: await recentMistakeNodeIds(ctx.db, user.id, new Date(now.getTime() - WEAK_WINDOW_MS), MAX_WEAK_NODES, nodeIds),
    graph,
  })
}

/** Composes today's session. Nothing is persisted, so a restart recomposes it from what is still due. */
export async function startSession(ctx: ServiceContext, snap: Snapshot): Promise<SessionDTO> {
  const { user, goal, graph } = snap
  const plan = await planSession(ctx, snap)
  const id = crypto.randomUUID()
  // Seeds the review order and which cards are asked the other way round: the same for a plan all day,
  // so a reopened session keeps its order (and tests are stable).
  const seed = `${goal.id}:${localDayKey(snap.now, user.timeZone)}`

  const explanationLocale = toLocale(user.explanationLocale)
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]))
  const nodeOf = (id: string): GraphNode => {
    const node = nodes.get(id)
    if (!node) throw new ApiError('internal', `Session refers to unknown node ${id}`)
    return node
  }

  async function toStep(s: SessionStep): Promise<StepDTO> {
    switch (s.kind) {
      case 'reviews': {
        const cards = interleaveByTopic(inFaceOrder(await getCards(ctx.db, user.id, s.cardIds), nodeOf), (c) => c.nodeId, seed)
        const random = seededRandom(`${seed}:mode`)
        // The step opens on a recognition card, a warm-up; production can come from the second card on.
        const recallOnly = () => 1
        return { kind: 'reviews', minutes: s.minutes, cards: cards.map((c, i) => toReviewCard(c, i === 0 ? recallOnly : random)) }
      }
      case 'new':
        return {
          kind: 'new',
          minutes: s.minutes,
          nodes: await Promise.all(s.nodeIds.map(nodeOf).map(async (node) => ({
            ...nodeRef(node),
            explanation: await ctx.content.explanation(node, explanationLocale),
            examples: node.examples,
            items: node.items,
          }))),
        }
      case 'practice':
      case 'talk':
        return { kind: s.kind, minutes: s.minutes, nodes: s.nodeIds.map(nodeOf).map(nodeRef) }
      case 'task': {
        const node = nodeOf(s.nodeId)
        return { kind: 'task', minutes: s.minutes, node: nodeRef(node), task: node.tasks[0] ?? null }
      }
    }
  }

  const steps = await Promise.all(plan.steps.map(toStep))
  prefetchAudio(ctx, graph, steps.flatMap(audioFronts))
  return {
    id,
    totalMinutes: steps.reduce((sum, s) => sum + s.minutes, 0),
    goalMinutes: goal.minutesPerDay,
    empty: plan.empty,
    steps,
  }
}

export async function submitReview(
  ctx: ServiceContext,
  user: UserRow,
  i: SubmitReviewInput,
): Promise<{ duplicate: boolean; nextDue: string }> {
  const [owned] = await getCards(ctx.db, user.id, [i.cardId])
  if (!owned) throw new ApiError('not_found', `Card ${i.cardId} not found`)
  const { card, duplicate } = await recordReview(ctx.db, {
    ...i, userId: user.id, now: ctx.clock(), timeZone: user.timeZone, retention: user.desiredRetention,
  })
  return { duplicate, nextDue: card.due.toISOString() }
}

/**
 * One card per item and example. A node with no faces creates nothing and stays available:
 * a known v0 limit until Plan 3 generates content.
 */
export async function completeNewNode(
  ctx: ServiceContext,
  user: UserRow,
  i: CompleteNewNodeInput,
): Promise<{ cardsCreated: number }> {
  const { graph } = await ctx.graph()
  const node = graph.nodes.find((n) => n.id === i.nodeId)
  if (!node) throw new ApiError('not_found', `Node ${i.nodeId} not found`)
  const faces = facesOf(node).map(toFace)
  prefetchAudio(ctx, graph, faces.filter((f) => f.front.audio).map((f) => f.front.target))
  return { cardsCreated: await createCardsForNode(ctx.db, { userId: user.id, nodeId: node.id, faces, now: ctx.clock() }) }
}

/** Queues clips for the texts a step will offer to play, so the play button answers at once. */
function prefetchAudio(ctx: ServiceContext, graph: Graph, texts: string[]): void {
  if (graph.targetLanguage !== null && texts.length > 0) ctx.prefetch.add(texts, graph.targetLanguage)
}

function audioFronts(step: StepDTO): string[] {
  switch (step.kind) {
    case 'reviews':
      return step.cards.filter((c) => c.audio).map((c) => c.target)
    case 'new':
      return step.nodes.flatMap((n) => [...n.items, ...n.examples]).filter((t) => t.audio).map((t) => t.target)
    default:
      return []
  }
}

function facesOf(node: GraphNode): LearnText[] {
  return [...node.items, ...node.examples]
}

function toFace(t: LearnText): Face {
  return { front: { target: t.target, audio: t.audio ?? false }, back: { gloss: t.gloss } }
}

/**
 * Cards created together share a due time and get random ids, so due order alone is arbitrary
 * within a node. Keep nodes in due order and each node's cards in its item-then-example order;
 * `interleaveByTopic` then mixes the nodes, each keeping this order.
 */
function inFaceOrder(cards: StoredCard[], nodeOf: (id: string) => GraphNode): StoredCard[] {
  const nodeRank = new Map<string, number>()
  for (const c of cards) if (!nodeRank.has(c.nodeId)) nodeRank.set(c.nodeId, nodeRank.size)
  const faceIndex = (c: StoredCard): number => {
    const target = parseFace(c).front.target
    return facesOf(nodeOf(c.nodeId)).findIndex((t) => t.target === target)
  }
  return [...cards].sort((a, b) => (nodeRank.get(a.nodeId) ?? 0) - (nodeRank.get(b.nodeId) ?? 0) || faceIndex(a) - faceIndex(b))
}

function toReviewCard(c: StoredCard, random: () => number): ReviewCardDTO {
  const { front, back } = parseFace(c)
  const mode = reviewMode({ state: c.state, target: front.target }, random)
  return { cardId: c.cardId, nodeId: c.nodeId, target: front.target, gloss: back.gloss, audio: front.audio, mode }
}

/** Stored jsonb is untrusted at this boundary; only toFace writes cards in Plan 2. */
function parseFace(c: StoredCard): Face {
  const { front, back } = c
  if (isRecord(front) && typeof front['target'] === 'string' && isRecord(back) && isRecord(back['gloss'])) {
    const stored = back['gloss']
    const gloss: Localized = {}
    for (const locale of LOCALES) {
      const text = stored[locale]
      if (typeof text === 'string') gloss[locale] = text
    }
    return { front: { target: front['target'], audio: front['audio'] === true }, back: { gloss } }
  }
  throw new ApiError('internal', `Card ${c.cardId} has an unknown face shape`)
}

function toLocale(value: string): Locale {
  const locale = LOCALES.find((l) => l === value)
  if (!locale) throw new ApiError('internal', `Stored locale ${value} is not supported`)
  return locale
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
