import { and, asc, count, eq, inArray } from 'drizzle-orm'
import type { Db } from '../client'
import { type ChunkMeta, journeyMedia, type JourneyMediaKind, libraryChunks, librarySources } from '../schema'

export type JourneyMediaInput = Omit<typeof journeyMedia.$inferInsert, 'goalId'>

/** A stored pick with the caption or sentence it points at. */
export interface JourneyMediaRow {
  nodeId: string
  kind: JourneyMediaKind
  chunkId: string
  phrase: string
  rank: number
  text: string
  meta: ChunkMeta
  sourceTitle: string
}

const INSERT_BATCH = 1_000

/**
 * The plan's picks become exactly `rows`, in one transaction, so a reader never sees half a match.
 * A pick whose source was removed while matching ran is dropped, as the cascade would have dropped it.
 */
export async function replaceJourneyMedia(db: Db, goalId: string, rows: JourneyMediaInput[]): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(journeyMedia).where(eq(journeyMedia.goalId, goalId))
    const ids = [...new Set(rows.map((r) => r.chunkId))]
    const live = new Set<string>()
    for (let i = 0; i < ids.length; i += INSERT_BATCH) {
      const found = await tx.select({ id: libraryChunks.id }).from(libraryChunks).where(inArray(libraryChunks.id, ids.slice(i, i + INSERT_BATCH)))
      for (const { id } of found) live.add(id)
    }
    const kept = rows.filter((r) => live.has(r.chunkId))
    for (let i = 0; i < kept.length; i += INSERT_BATCH) {
      await tx.insert(journeyMedia).values(kept.slice(i, i + INSERT_BATCH).map((r) => ({ ...r, goalId })))
    }
  })
}

/** The plan's picks, or one topic's, by topic, clips first, each kind best first. */
export async function listJourneyMedia(db: Db, goalId: string, nodeId?: string): Promise<JourneyMediaRow[]> {
  return db.select({
    nodeId: journeyMedia.nodeId,
    kind: journeyMedia.kind,
    chunkId: journeyMedia.chunkId,
    phrase: journeyMedia.phrase,
    rank: journeyMedia.rank,
    text: libraryChunks.text,
    meta: libraryChunks.meta,
    sourceTitle: librarySources.title,
  }).from(journeyMedia)
    .innerJoin(libraryChunks, eq(libraryChunks.id, journeyMedia.chunkId))
    .innerJoin(librarySources, eq(librarySources.id, libraryChunks.sourceId))
    .where(and(eq(journeyMedia.goalId, goalId), nodeId === undefined ? undefined : eq(journeyMedia.nodeId, nodeId)))
    .orderBy(asc(journeyMedia.nodeId), asc(journeyMedia.kind), asc(journeyMedia.rank))
}

/** How many clips each topic of the plan has; topics without any are left out. */
export async function journeyClipCounts(db: Db, goalId: string): Promise<Map<string, number>> {
  const rows = await db.select({ nodeId: journeyMedia.nodeId, clips: count() }).from(journeyMedia)
    .where(and(eq(journeyMedia.goalId, goalId), eq(journeyMedia.kind, 'clip')))
    .groupBy(journeyMedia.nodeId)
  return new Map(rows.map((r) => [r.nodeId, r.clips]))
}
