import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { type AttemptOutcome, type CardState, localDayKey, newCard, ratingFromOutcome, reviewCard } from '@allemni/core'
import type { Db } from '../client'
import { cards, evidence, reviews, type StoredCardState } from '../schema'

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

function toStored(c: CardState): StoredCardState {
  return { ...c, due: c.due.toISOString(), lastReview: c.lastReview?.toISOString() ?? null }
}

function fromStored(s: StoredCardState): CardState {
  return { ...s, due: new Date(s.due), lastReview: s.lastReview === null ? null : new Date(s.lastReview) }
}

export async function createCard(
  db: Db | Tx,
  c: { userId: string; nodeId: string; front: unknown; back: unknown; now: Date },
): Promise<string> {
  const [row] = await db.insert(cards).values({
    userId: c.userId, nodeId: c.nodeId, front: c.front, back: c.back, fsrs: toStored(newCard(c.now)),
  }).returning({ id: cards.id })
  if (!row) throw new Error('card insert returned no row')
  return row.id
}

async function getCard(db: Db | Tx, userId: string, cardId: string): Promise<CardState> {
  const [row] = await db.select({ fsrs: cards.fsrs }).from(cards).where(and(eq(cards.id, cardId), eq(cards.userId, userId)))
  if (!row) throw new Error(`Card ${cardId} not found for user ${userId}`)
  return fromStored(row.fsrs)
}

/**
 * Applies one review. Idempotent on submissionId: a repeat changes nothing and
 * returns the current card with duplicate: true.
 */
export async function recordReview(
  db: Db,
  a: { submissionId: string; userId: string; cardId: string; outcome: AttemptOutcome; now: Date; timeZone: string; retention?: number },
): Promise<{ card: CardState; duplicate: boolean }> {
  return db.transaction(async (tx) => {
    const rating = ratingFromOutcome(a.outcome)
    const inserted = await tx.insert(reviews)
      .values({ id: a.submissionId, userId: a.userId, cardId: a.cardId, rating, outcome: a.outcome, at: a.now })
      .onConflictDoNothing({ target: reviews.id })
      .returning({ id: reviews.id })
    if (inserted.length === 0) return { card: await getCard(tx, a.userId, a.cardId), duplicate: true }

    const card = reviewCard(await getCard(tx, a.userId, a.cardId), rating, a.now, { retention: a.retention })
    const [row] = await tx.update(cards).set({ fsrs: toStored(card) })
      .where(eq(cards.id, a.cardId)).returning({ nodeId: cards.nodeId })
    if (!row) throw new Error(`Card ${a.cardId} vanished during review`)
    await tx.insert(evidence).values({
      id: a.submissionId, userId: a.userId, nodeId: row.nodeId, source: 'review',
      correct: a.outcome.correct, checked: true, sessionDay: localDayKey(a.now, a.timeZone), at: a.now,
    })
    return { card, duplicate: false }
  })
}

/**
 * Creates one card per face for a node, once: if the user already has any card for it, creates nothing and returns 0.
 * The cards are due at `due` when given, else now.
 */
export async function createCardsForNode(
  db: Db,
  a: { userId: string; nodeId: string; faces: { front: unknown; back: unknown }[]; now: Date; due?: Date },
): Promise<number> {
  return db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: cards.id }).from(cards)
      .where(and(eq(cards.userId, a.userId), eq(cards.nodeId, a.nodeId))).limit(1)
    if (existing || a.faces.length === 0) return 0
    const fsrs = toStored({ ...newCard(a.now), due: a.due ?? a.now })
    await tx.insert(cards).values(a.faces.map((f) => ({ userId: a.userId, nodeId: a.nodeId, front: f.front, back: f.back, fsrs })))
    return a.faces.length
  })
}

export async function nodeIdsWithCards(db: Db, userId: string): Promise<Set<string>> {
  const rows = await db.selectDistinct({ nodeId: cards.nodeId }).from(cards).where(eq(cards.userId, userId))
  return new Set(rows.map((r) => r.nodeId))
}

/** The user's cards among cardIds, in cardIds order. Unknown or foreign ids are dropped. */
export async function getCards(
  db: Db,
  userId: string,
  cardIds: string[],
): Promise<{ cardId: string; nodeId: string; front: unknown; back: unknown; state: StoredCardState['state'] }[]> {
  if (cardIds.length === 0) return []
  const rows = await db.select({ cardId: cards.id, nodeId: cards.nodeId, front: cards.front, back: cards.back, state: sql<StoredCardState['state']>`${cards.fsrs}->>'state'` }).from(cards)
    .where(and(eq(cards.userId, userId), inArray(cards.id, cardIds)))
  const byId = new Map(rows.map((r) => [r.cardId, r]))
  return cardIds.flatMap((id) => byId.get(id) ?? [])
}

const due = sql`(${cards.fsrs}->>'due')::timestamptz`

/** `nodeIds`: only cards of these nodes (the active plan's graph); cards belong to the learner, not a plan. */
export async function listDue(db: Db, userId: string, now: Date, limit: number, nodeIds?: readonly string[]): Promise<{ cardId: string; nodeId: string }[]> {
  if (nodeIds && nodeIds.length === 0) return []
  return db.select({ cardId: cards.id, nodeId: cards.nodeId }).from(cards)
    .where(and(eq(cards.userId, userId), sql`${due} <= ${now.toISOString()}::timestamptz`, nodeIds ? inArray(cards.nodeId, [...nodeIds]) : undefined))
    .orderBy(asc(due), asc(cards.id))
    .limit(limit)
}

/** How many of the user's cards on `nodeIds` (one plan's graph) are due at `now`; 0 for no nodes. */
export async function countDue(db: Db, userId: string, now: Date, nodeIds: readonly string[]): Promise<number> {
  if (nodeIds.length === 0) return 0
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(cards)
    .where(and(eq(cards.userId, userId), sql`${due} <= ${now.toISOString()}::timestamptz`, inArray(cards.nodeId, [...nodeIds])))
  return row?.n ?? 0
}

/** boost_card: make every card for this node due now. */
export async function boostCards(db: Db | Tx, userId: string, nodeId: string, now: Date): Promise<void> {
  await db.update(cards)
    .set({ fsrs: sql`jsonb_set(${cards.fsrs}, '{due}', to_jsonb(${now.toISOString()}::text))` })
    .where(and(eq(cards.userId, userId), eq(cards.nodeId, nodeId)))
}
