import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import type { Db } from '../client'
import { learnerNotes } from '../schema'

export type NoteRow = typeof learnerNotes.$inferSelect
export type NoteStatus = NoteRow['status']

const MAX_ACTIVE_NOTES = 30

/** Adds an active note, then archives the oldest active notes beyond MAX_ACTIVE_NOTES. */
export async function addNote(db: Db, a: { userId: string; text: string; source: string; now: Date }): Promise<NoteRow> {
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(learnerNotes)
      .values({ userId: a.userId, text: a.text, source: a.source, createdAt: a.now }).returning()
    if (!row) throw new Error('note insert returned no row')

    const active = and(eq(learnerNotes.userId, a.userId), eq(learnerNotes.status, 'active'))
    const overflow = await tx.select({ id: learnerNotes.id }).from(learnerNotes).where(active)
      .orderBy(desc(learnerNotes.createdAt), desc(learnerNotes.id)).offset(MAX_ACTIVE_NOTES)
    if (overflow.length > 0) {
      await tx.update(learnerNotes).set({ status: 'archived' }).where(inArray(learnerNotes.id, overflow.map((o) => o.id)))
    }
    return row
  })
}

/** Newest first. */
export async function listNotes(db: Db, userId: string, status?: NoteStatus): Promise<NoteRow[]> {
  return db.select().from(learnerNotes)
    .where(and(eq(learnerNotes.userId, userId), status ? eq(learnerNotes.status, status) : undefined))
    .orderBy(desc(learnerNotes.createdAt), asc(learnerNotes.id))
}

/** Null when the note doesn't exist for this user. */
export async function updateNote(db: Db, userId: string, id: string, text: string): Promise<NoteRow | null> {
  const [row] = await db.update(learnerNotes).set({ text })
    .where(and(eq(learnerNotes.id, id), eq(learnerNotes.userId, userId))).returning()
  return row ?? null
}

/** Null when the note doesn't exist for this user. */
export async function archiveNote(db: Db, userId: string, id: string): Promise<NoteRow | null> {
  const [row] = await db.update(learnerNotes).set({ status: 'archived' })
    .where(and(eq(learnerNotes.id, id), eq(learnerNotes.userId, userId))).returning()
  return row ?? null
}
