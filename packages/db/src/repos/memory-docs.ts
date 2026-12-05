import { and, eq, inArray } from 'drizzle-orm'
import type { Db } from '../client'
import { type MemoryDocKind, memoryDocs } from '../schema'

export type MemoryDocRow = typeof memoryDocs.$inferSelect

/** Every document of this learner in the given scopes ('global' or goal ids). */
export async function getDocs(db: Db, userId: string, scopes: string[]): Promise<MemoryDocRow[]> {
  if (scopes.length === 0) return []
  return db.select().from(memoryDocs).where(and(eq(memoryDocs.userId, userId), inArray(memoryDocs.scope, scopes)))
}

/** Replaces the one document for this learner, scope and kind. */
export async function putDoc(
  db: Db,
  a: { userId: string; scope: string; kind: MemoryDocKind; body: string; now: Date },
): Promise<MemoryDocRow> {
  const [row] = await db.insert(memoryDocs)
    .values({ userId: a.userId, scope: a.scope, kind: a.kind, body: a.body, updatedAt: a.now })
    .onConflictDoUpdate({ target: [memoryDocs.userId, memoryDocs.scope, memoryDocs.kind], set: { body: a.body, updatedAt: a.now } })
    .returning()
  if (!row) throw new Error('memory doc upsert returned no row')
  return row
}
