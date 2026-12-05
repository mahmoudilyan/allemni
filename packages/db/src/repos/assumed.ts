import { eq } from 'drizzle-orm'
import type { Db } from '../client'
import { assumedNodes } from '../schema'

/** Marks nodes as assumed known. Returns how many were new; already-assumed nodes keep their first source and time. */
export async function assumeNodes(
  db: Db,
  a: { userId: string; nodeIds: string[]; source: string; now: Date },
): Promise<number> {
  if (a.nodeIds.length === 0) return 0
  const inserted = await db.insert(assumedNodes)
    .values(a.nodeIds.map((nodeId) => ({ userId: a.userId, nodeId, source: a.source, at: a.now })))
    .onConflictDoNothing({ target: [assumedNodes.userId, assumedNodes.nodeId] })
    .returning({ nodeId: assumedNodes.nodeId })
  return inserted.length
}

export async function listAssumed(db: Db, userId: string): Promise<Set<string>> {
  const rows = await db.select({ nodeId: assumedNodes.nodeId }).from(assumedNodes).where(eq(assumedNodes.userId, userId))
  return new Set(rows.map((r) => r.nodeId))
}
