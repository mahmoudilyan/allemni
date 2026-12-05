import { and, eq, sql } from 'drizzle-orm'
import type { Db } from '../client'
import { type WeeklyDecision, weeklyReviews } from '../schema'

export type WeeklyRow = typeof weeklyReviews.$inferSelect

export async function getWeekly(db: Db, userId: string, week: string): Promise<WeeklyRow | null> {
  const [row] = await db.select().from(weeklyReviews).where(and(eq(weeklyReviews.userId, userId), eq(weeklyReviews.week, week)))
  return row ?? null
}

/** Upserts the week's payload. Decisions already made are kept. */
export async function saveWeekly(
  db: Db,
  w: { userId: string; week: string; payload: WeeklyRow['payload'] },
): Promise<WeeklyRow> {
  const [row] = await db.insert(weeklyReviews).values(w)
    .onConflictDoUpdate({ target: [weeklyReviews.userId, weeklyReviews.week], set: { payload: w.payload } })
    .returning()
  if (!row) throw new Error('weekly upsert returned no row')
  return row
}

/** Records one suggestion's decision. Null when the user has no review for that week. */
export async function decideWeekly(
  db: Db,
  d: { userId: string; week: string; suggestionId: string; decision: WeeklyDecision },
): Promise<WeeklyRow | null> {
  const [row] = await db.update(weeklyReviews)
    .set({ decided: sql`${weeklyReviews.decided} || jsonb_build_object(${d.suggestionId}::text, ${d.decision}::text)` })
    .where(and(eq(weeklyReviews.userId, d.userId), eq(weeklyReviews.week, d.week)))
    .returning()
  return row ?? null
}
