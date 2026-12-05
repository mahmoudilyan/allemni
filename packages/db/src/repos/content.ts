import { and, asc, eq, inArray } from 'drizzle-orm'
import type { Db } from '../client'
import { type ContentPayload, generatedContent } from '../schema'

export type ContentRow = typeof generatedContent.$inferSelect
export type ContentKind = ContentRow['kind']

/**
 * Stores validated content in one statement. Idempotent on (graph, node, locale, kind, payload.id):
 * a row that already exists is skipped, not replaced. Returns how many rows were new.
 */
export async function saveContent(
  db: Db,
  rows: { graphId: string; nodeId: string; locale: string; kind: ContentKind; payload: ContentPayload; now: Date }[],
): Promise<number> {
  if (rows.length === 0) return 0
  const inserted = await db.insert(generatedContent)
    .values(rows.map((r) => ({ graphId: r.graphId, nodeId: r.nodeId, locale: r.locale, kind: r.kind, payload: r.payload, createdAt: r.now })))
    .onConflictDoNothing()
    .returning({ id: generatedContent.id })
  return inserted.length
}

export async function getContent(
  db: Db,
  q: { graphId: string; nodeIds: string[]; locale: string; kind: ContentKind },
): Promise<ContentRow[]> {
  if (q.nodeIds.length === 0) return []
  return db.select().from(generatedContent)
    .where(and(
      eq(generatedContent.graphId, q.graphId), inArray(generatedContent.nodeId, q.nodeIds),
      eq(generatedContent.locale, q.locale), eq(generatedContent.kind, q.kind),
    ))
    .orderBy(asc(generatedContent.createdAt), asc(generatedContent.id))
}
