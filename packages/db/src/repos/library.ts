import { and, asc, cosineDistance, desc, eq, getTableColumns, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm'
import type { Db } from '../client'
import { type ChunkMeta, type LibraryKind, libraryChunks, librarySources, type SourceNote, type SourceStatus } from '../schema'

export type SourceRow = typeof librarySources.$inferSelect & { embedded: number }

/** The active plan's own sources plus the shared ones of its language. */
export interface LibraryScope {
  goalId: string | null
  language: string | null
}

export interface ChunkInput {
  ord: number
  text: string
  norm: string
  meta: ChunkMeta
}

export interface ChunkHit {
  chunkId: string
  sourceId: string
  text: string
  meta: ChunkMeta
  /** Higher is better; comparable only within one search. */
  rank: number
}

/** Only the learner's own materials are embedded; the big free corpora are text search only. */
const EMBEDDED_KINDS: LibraryKind[] = ['file', 'web', 'youtube']
const INSERT_BATCH = 1_000

function inScope(userId: string, scope: LibraryScope): SQL | undefined {
  const own = scope.goalId ? eq(librarySources.goalId, scope.goalId) : undefined
  const shared = scope.language ? and(isNull(librarySources.goalId), eq(librarySources.language, scope.language)) : undefined
  return and(eq(librarySources.userId, userId), or(own, shared) ?? sql`false`)
}

export async function createSource(
  db: Db,
  a: {
    userId: string
    goalId: string | null
    kind: LibraryKind
    title: string
    uri?: string | null
    language?: string | null
    license?: string | null
    note?: SourceNote | null
  },
): Promise<SourceRow> {
  const [row] = await db.insert(librarySources).values(a).returning()
  if (!row) throw new Error('source insert returned no row')
  return { ...row, embedded: 0 }
}

/** Null when the source no longer exists (removed mid-import). */
export async function setSourceStatus(
  db: Db,
  id: string,
  patch: { status: SourceStatus; error?: string | null; items?: number; note?: SourceNote | null },
): Promise<typeof librarySources.$inferSelect | null> {
  const [row] = await db.update(librarySources).set({ error: null, ...patch }).where(eq(librarySources.id, id)).returning()
  return row ?? null
}

/** Newest first, with how many chunks already have an embedding. */
export async function listSources(db: Db, userId: string, scope: LibraryScope): Promise<SourceRow[]> {
  // Spelled out because drizzle renders a single-table select's columns unqualified, so `id` would bind to the chunk.
  const embedded = sql<number>`(select count(*)::int from library_chunks c
    where c.source_id = library_sources.id and c.embedding is not null)`
  return db.select({ ...getTableColumns(librarySources), embedded }).from(librarySources)
    .where(inScope(userId, scope)).orderBy(desc(librarySources.createdAt), asc(librarySources.id))
}

/** Its chunks go with it (cascade). False when the learner has no such source. */
export async function deleteSource(db: Db, userId: string, id: string): Promise<boolean> {
  const rows = await db.delete(librarySources)
    .where(and(eq(librarySources.id, id), eq(librarySources.userId, userId))).returning({ id: librarySources.id })
  return rows.length > 0
}

export async function insertChunks(db: Db, sourceId: string, rows: ChunkInput[]): Promise<void> {
  const [source] = await db.select({ userId: librarySources.userId }).from(librarySources).where(eq(librarySources.id, sourceId))
  if (!source) throw new Error(`Source ${sourceId} not found`)
  for (let i = 0; i < rows.length; i += INSERT_BATCH) {
    const batch = rows.slice(i, i + INSERT_BATCH).map((r) => ({ ...r, sourceId, userId: source.userId }))
    await db.transaction(async (tx) => {
      await tx.insert(libraryChunks).values(batch)
    })
  }
}

/** Oldest sources first, in reading order. */
export async function chunksMissingEmbedding(db: Db, limit: number): Promise<{ id: string; sourceId: string; text: string }[]> {
  return db.select({ id: libraryChunks.id, sourceId: libraryChunks.sourceId, text: libraryChunks.text })
    .from(libraryChunks).innerJoin(librarySources, eq(librarySources.id, libraryChunks.sourceId))
    .where(and(isNull(libraryChunks.embedding), inArray(librarySources.kind, EMBEDDED_KINDS)))
    .orderBy(asc(librarySources.createdAt), asc(libraryChunks.sourceId), asc(libraryChunks.ord)).limit(limit)
}

export async function setEmbeddings(db: Db, rows: { id: string; vector: number[] }[]): Promise<void> {
  await db.transaction(async (tx) => {
    for (const r of rows) await tx.update(libraryChunks).set({ embedding: r.vector }).where(eq(libraryChunks.id, r.id))
  })
}

const hitColumns = { chunkId: libraryChunks.id, sourceId: libraryChunks.sourceId, text: libraryChunks.text, meta: libraryChunks.meta }

/** Searches ready sources only, so an import in progress or one that failed never shows up. */
function searchable(userId: string, scope: LibraryScope): SQL | undefined {
  return and(inScope(userId, scope), eq(librarySources.status, 'ready'))
}

/** `tsquery` is a to_tsquery('simple') expression over normalised text, e.g. `ev:*`. */
export async function textSearch(
  db: Db,
  a: { userId: string; scope: LibraryScope; tsquery: string; kinds?: LibraryKind[]; limit: number },
): Promise<ChunkHit[]> {
  const query = sql`to_tsquery('simple', ${a.tsquery})`
  const rank = sql<number>`ts_rank(${libraryChunks.tsv}, ${query})`
  return db.select({ ...hitColumns, rank }).from(libraryChunks)
    .innerJoin(librarySources, eq(librarySources.id, libraryChunks.sourceId))
    .where(and(
      searchable(a.userId, a.scope),
      sql`${libraryChunks.tsv} @@ ${query}`,
      a.kinds ? inArray(librarySources.kind, a.kinds) : undefined,
    ))
    .orderBy(desc(rank), asc(libraryChunks.id)).limit(a.limit)
}

/** Cosine similarity over embedded chunks; rank is 1 - cosine distance. */
export async function vectorSearch(
  db: Db,
  a: { userId: string; scope: LibraryScope; vector: number[]; limit: number },
): Promise<ChunkHit[]> {
  const distance = cosineDistance(libraryChunks.embedding, a.vector)
  return db.select({ ...hitColumns, rank: sql<number>`1 - (${distance})` }).from(libraryChunks)
    .innerJoin(librarySources, eq(librarySources.id, libraryChunks.sourceId))
    .where(and(searchable(a.userId, a.scope), isNotNull(libraryChunks.embedding)))
    .orderBy(distance, asc(libraryChunks.id)).limit(a.limit)
}
