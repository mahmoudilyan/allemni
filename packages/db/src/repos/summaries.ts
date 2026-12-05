import { and, desc, eq, gte } from 'drizzle-orm'
import type { Db } from '../client'
import { type SessionSummary, sessionSummaries } from '../schema'

export type SummaryRow = typeof sessionSummaries.$inferSelect

/** `goalId` is the plan the summary belongs to; null only for summaries made outside any plan. */
export async function addSummary(
  db: Db,
  a: { userId: string; goalId?: string | null; kind: SummaryRow['kind']; sessionDay: string; summary: SessionSummary; now: Date },
): Promise<SummaryRow> {
  const [row] = await db.insert(sessionSummaries)
    .values({ userId: a.userId, goalId: a.goalId ?? null, kind: a.kind, sessionDay: a.sessionDay, summary: a.summary, at: a.now }).returning()
  if (!row) throw new Error('summary insert returned no row')
  return row
}

/** The n most recent, newest first; only one plan's, and only those at or after `since`, when given. */
export async function recentSummaries(
  db: Db,
  userId: string,
  n: number,
  filter: { goalId?: string; since?: Date } = {},
): Promise<SummaryRow[]> {
  return db.select().from(sessionSummaries)
    .where(and(
      eq(sessionSummaries.userId, userId),
      filter.goalId === undefined ? undefined : eq(sessionSummaries.goalId, filter.goalId),
      filter.since === undefined ? undefined : gte(sessionSummaries.at, filter.since),
    ))
    .orderBy(desc(sessionSummaries.at), desc(sessionSummaries.id)).limit(n)
}
