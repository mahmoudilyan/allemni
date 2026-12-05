import { and, asc, desc, eq } from 'drizzle-orm'
import type { Db } from '../client'
import { talkTurns } from '../schema'

export type TalkTurnRow = typeof talkTurns.$inferSelect

/** Idempotent on id: pass the client submission id for learner turns. Tutor turns may omit it. */
export async function addTalkTurn(
  db: Db,
  t: { id?: string; userId: string; threadId: string; role: TalkTurnRow['role']; text: string; now: Date },
): Promise<{ duplicate: boolean }> {
  const inserted = await db.insert(talkTurns)
    .values({ id: t.id, userId: t.userId, threadId: t.threadId, role: t.role, text: t.text, at: t.now })
    .onConflictDoNothing({ target: talkTurns.id })
    .returning({ id: talkTurns.id })
  return { duplicate: inserted.length === 0 }
}

/** The thread's turns in the order they were added. */
export async function listTalk(db: Db, userId: string, threadId: string): Promise<TalkTurnRow[]> {
  return db.select().from(talkTurns)
    .where(and(eq(talkTurns.userId, userId), eq(talkTurns.threadId, threadId)))
    .orderBy(asc(talkTurns.seq))
}

/** The learner's n most recent turns across every thread, newest first. */
export async function recentTalkTurns(db: Db, userId: string, n: number): Promise<TalkTurnRow[]> {
  return db.select().from(talkTurns).where(eq(talkTurns.userId, userId)).orderBy(desc(talkTurns.seq)).limit(n)
}
