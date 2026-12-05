import { ApiError, type ClipDTO, type LibraryHitDTO, type LibrarySearchDTO, type SourceDTO, type AllemniApi } from '@allemni/contract'
import { chunkText, normalizeTr, prefixQuery, rrf } from '@allemni/core'
import {
  type ChunkHit,
  type ChunkMeta,
  createSource,
  deleteSource,
  getActiveGoal,
  insertChunks,
  type LibraryKind,
  type LibraryScope,
  listSources,
  setSourceStatus,
  type SourceRow,
  textSearch,
  type UserRow,
  vectorSearch,
} from '@allemni/db'
import { basename } from 'node:path'
import { readFileText } from '../library/files'
import { fetchPage, systemResolve, type WebDeps } from '../library/web'
import type { ServiceContext } from './context'
import { requireUser } from './user'

type LibraryApi = Pick<AllemniApi, 'listSources' | 'addFiles' | 'addWebPage' | 'removeSource' | 'searchLibrary'>

export interface LibraryDeps extends WebDeps {
  /** Main's open-file dialog; empty when the learner cancels. */
  pickFiles: () => Promise<string[]>
  /** Called when a source is removed, so the plans' clips and sentences are matched again. */
  sourcesChanged?: () => void
}

/** Each list fused by `rrf` is cut here first. */
const CANDIDATES = 50

/** What a loader hands to chunking: a run of text and the meta its chunks carry (a pdf page). */
type Piece = { text: string; meta: ChunkMeta }

/** The active plan's own sources plus the shared ones of its language (the seed's before the first plan). */
export async function scopeOf(ctx: ServiceContext, user: UserRow): Promise<LibraryScope> {
  const goal = await getActiveGoal(ctx.db, user.id)
  const { graph } = goal ? await ctx.graphOf(goal) : await ctx.seed()
  return { goalId: goal?.id ?? null, language: graph.targetLanguage ?? null }
}

export function toSourceDTO(row: Omit<SourceRow, 'embedded'> & { embedded?: number }): SourceDTO {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    uri: row.uri,
    language: row.language,
    planId: row.goalId,
    items: row.items,
    embedded: row.embedded ?? 0,
    status: row.status,
    error: row.error,
    note: row.note,
    license: row.license,
    createdAt: row.createdAt.toISOString(),
  }
}

/**
 * Passages for the tutor's context and the lesson, best first. Same search as the Library screen;
 * an unsearchable query (only punctuation) finds nothing.
 */
export async function findPassages(ctx: ServiceContext, user: UserRow, query: string, limit: number): Promise<{ sourceTitle: string; text: string }[]> {
  const { hits } = await search(ctx, user, query, limit)
  return hits.map((h) => ({ sourceTitle: h.sourceTitle, text: h.text }))
}

/**
 * Full-text and vector candidates fused by rank. `hybrid` only when the vector half returned
 * something, i.e. the model is ready and this scope has embedded chunks.
 */
async function search(ctx: ServiceContext, user: UserRow, query: string, limit: number): Promise<LibrarySearchDTO> {
  let tsquery: string
  try {
    tsquery = prefixQuery(query)
  } catch (error) {
    if (error instanceof RangeError) return { mode: 'text', hits: [] }
    throw error
  }
  const scope = await scopeOf(ctx, user)
  const [byText, byVector, sources] = await Promise.all([
    textSearch(ctx.db, { userId: user.id, scope, tsquery, limit: CANDIDATES }),
    vectorCandidates(ctx, user.id, scope, query),
    listSources(ctx.db, user.id, scope),
  ])
  const chunks = new Map([...byText, ...byVector].map((h) => [h.chunkId, h]))
  const titles = new Map(sources.map((s) => [s.id, s]))
  const hits = rrf([byText.map((h) => h.chunkId), byVector.map((h) => h.chunkId)])
    .slice(0, limit)
    .flatMap(({ id }) => {
      const chunk = chunks.get(id)
      const source = chunk && titles.get(chunk.sourceId)
      return chunk && source ? [toHit(chunk, source)] : []
    })
  return { mode: byVector.length > 0 ? 'hybrid' : 'text', hits }
}

async function vectorCandidates(ctx: ServiceContext, userId: string, scope: LibraryScope, query: string): Promise<ChunkHit[]> {
  if (ctx.embedder.status() !== 'ready') return []
  try {
    const [vector] = await ctx.embedder.embed([query], 'query')
    return vector ? await vectorSearch(ctx.db, { userId, scope, vector: Array.from(vector), limit: CANDIDATES }) : []
  } catch (error) {
    // Reported to the learner as `text` mode, not hidden.
    console.error('[library] query embedding failed', error)
    return []
  }
}

function toHit(chunk: ChunkHit, source: SourceRow): LibraryHitDTO {
  const hit: LibraryHitDTO = { chunkId: chunk.chunkId, sourceId: source.id, sourceTitle: source.title, kind: source.kind, text: chunk.text }
  const clip = source.kind === 'youtube' ? clipOf(chunk.meta, source.title, chunk.text) : null
  return clip ? { ...hit, clip } : hit
}

function clipOf(meta: ChunkMeta, title: string, text: string): ClipDTO | null {
  const { videoId, startMs, endMs, auto } = meta
  if (typeof videoId !== 'string' || typeof startMs !== 'number' || typeof endMs !== 'number') return null
  return { videoId, title, startMs, endMs, text, auto: auto === true }
}

/** A failed import's reason, as the Library screen shows it. Our own refusals carry a code; anything else is unreadable. */
function failureReason(error: unknown): string {
  if (error instanceof ApiError) return error.message
  console.error('[library] import failed', error)
  return 'unreadable'
}

export function libraryApi(ctx: ServiceContext, deps: Partial<LibraryDeps> = {}): LibraryApi {
  const web: WebDeps = { fetch: deps.fetch ?? globalThis.fetch, resolve: deps.resolve ?? systemResolve }
  const pickFiles = deps.pickFiles ?? (async () => [])

  async function startSource(user: UserRow, kind: LibraryKind, title: string, uri: string): Promise<SourceDTO> {
    const scope = await scopeOf(ctx, user)
    const created = await createSource(ctx.db, { userId: user.id, goalId: scope.goalId, kind, title, uri, language: scope.language })
    const row = await setSourceStatus(ctx.db, created.id, { status: 'indexing' })
    return toSourceDTO(row ?? created)
  }

  /** Runs after the add returns. The source ends `ready` with its chunks, or `failed` with a reason and none. */
  function ingest(sourceId: string, load: () => Promise<Piece[]>): void {
    const progress = (status: 'running' | 'ok' | 'failed', done: number) =>
      ctx.emit({ type: 'library.progress', sourceId, phase: 'parse', done, total: 1, status })
    const run = async () => {
      progress('running', 0)
      try {
        const chunks = (await load()).flatMap((p) => chunkText(p.text).map((text) => ({ text, meta: p.meta })))
        if (chunks.length === 0) throw new ApiError('invalid_input', 'empty')
        await insertChunks(ctx.db, sourceId, chunks.map((c, ord) => ({ ord, text: c.text, norm: normalizeTr(c.text), meta: c.meta })))
        await setSourceStatus(ctx.db, sourceId, { status: 'ready', items: chunks.length })
        progress('ok', 1)
        ctx.indexer.kick()
      } catch (error) {
        await setSourceStatus(ctx.db, sourceId, { status: 'failed', error: failureReason(error) })
        progress('failed', 0)
      }
      ctx.emit({ type: 'data.changed', scope: 'library' })
    }
    run().catch((error: unknown) => console.error('[library] could not record the import result', error))
  }

  return {
    async listSources() {
      const user = await requireUser(ctx)
      return (await listSources(ctx.db, user.id, await scopeOf(ctx, user))).map(toSourceDTO)
    },

    async addFiles() {
      const user = await requireUser(ctx)
      const added: SourceDTO[] = []
      for (const path of await pickFiles()) {
        const source = await startSource(user, 'file', basename(path).replace(/\.[^.]+$/u, ''), path)
        ingest(source.id, async () => {
          const file = await readFileText(path)
          return file.pages ? file.pages.map((text, i) => ({ text, meta: { page: i + 1 } })) : [{ text: file.text, meta: {} }]
        })
        added.push(source)
      }
      return added
    },

    async addWebPage({ url }) {
      const user = await requireUser(ctx)
      const { host, pathname } = new URL(url)
      // The article's own title isn't known until the fetch; the address names the source meanwhile and after.
      const source = await startSource(user, 'web', `${host}${pathname === '/' ? '' : pathname}`, url)
      ingest(source.id, async () => [{ text: (await fetchPage(url, web)).text, meta: {} }])
      return source
    },

    async removeSource({ id }) {
      const user = await requireUser(ctx)
      if (!(await deleteSource(ctx.db, user.id, id))) throw new ApiError('not_found', 'No such source')
      deps.sourcesChanged?.()
      ctx.emit({ type: 'data.changed', scope: 'library' })
      return (await listSources(ctx.db, user.id, await scopeOf(ctx, user))).map(toSourceDTO)
    },

    async searchLibrary({ query, limit = 10 }) {
      return search(ctx, await requireUser(ctx), query, limit)
    },
  }
}
