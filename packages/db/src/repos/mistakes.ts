import { and, desc, eq, gte, inArray, max } from 'drizzle-orm'
import { type Mistake, type MistakeAction, actionsForMistake } from '@allemni/core'
import type { Db } from '../client'
import { cards, mistakes } from '../schema'
import { boostCards, createCard } from './cards'

/** Logs the mistake and applies its card actions. Idempotent on m.id: a repeat applies nothing. */
export async function recordMistake(db: Db, userId: string, m: Mistake): Promise<MistakeAction[]> {
  return db.transaction(async (tx) => {
    const inserted = await tx.insert(mistakes).values({
      id: m.id, userId, nodeId: m.nodeId, kind: m.kind, utterance: m.utterance,
      correction: m.correction, confusedWith: m.confusedWithNodeId ?? null, source: m.source, at: m.at,
    }).onConflictDoNothing({ target: mistakes.id }).returning({ id: mistakes.id })
    if (inserted.length === 0) return []

    const owned = await tx.selectDistinct({ nodeId: cards.nodeId }).from(cards)
      .where(and(eq(cards.userId, userId), eq(cards.nodeId, m.nodeId)))
    const actions = actionsForMistake(m, (nodeId) => owned.some((c) => c.nodeId === nodeId))

    for (const action of actions) {
      if (action.kind === 'create_card') {
        await createCard(tx, { userId, nodeId: action.nodeId, front: action.front, back: action.back, now: m.at })
      } else if (action.kind === 'boost_card') {
        await boostCards(tx, userId, action.nodeId, m.at)
      }
    }
    return actions
  })
}

/** Distinct node ids with a mistake at or after `since`, most recent first. */
export async function recentMistakeNodeIds(db: Db, userId: string, since: Date, limit: number, nodeIds?: readonly string[]): Promise<string[]> {
  if (nodeIds && nodeIds.length === 0) return []
  const latest = max(mistakes.at)
  const rows = await db.select({ nodeId: mistakes.nodeId, latest }).from(mistakes)
    .where(and(eq(mistakes.userId, userId), gte(mistakes.at, since), nodeIds ? inArray(mistakes.nodeId, [...nodeIds]) : undefined))
    .groupBy(mistakes.nodeId)
    .orderBy(desc(latest), mistakes.nodeId)
    .limit(limit)
  return rows.map((r) => r.nodeId)
}

export type MistakeRow = typeof mistakes.$inferSelect

/** The user's mistakes at or after `since`, newest first. */
export async function listMistakes(db: Db, userId: string, q: { since: Date; limit: number }): Promise<MistakeRow[]> {
  return db.select().from(mistakes)
    .where(and(eq(mistakes.userId, userId), gte(mistakes.at, q.since)))
    .orderBy(desc(mistakes.at), desc(mistakes.id))
    .limit(q.limit)
}
