import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ApiError, type ClipDTO, SUGGESTED_CHANNELS, type SourceDTO, type SuggestedChannel, suggestedFor, type AllemniApi } from '@allemni/contract'
import { prefixQuery } from '@allemni/core'
import { type ChunkHit, createSource, deleteSource, insertChunks, type LibraryScope, listSources, setSourceStatus, textSearch, type UserRow } from '@allemni/db'
import { findYtDlp, importCaptions, isYouTubeUrl, runYtDlp, YTDLP_ARGS } from '../library/youtube'
import type { ServiceContext } from './context'
import { scopeOf, toSourceDTO } from './library'
import { requireUser } from './user'

type YouTubeApi = Pick<AllemniApi, 'addYouTube' | 'addSuggestedChannels' | 'findClips'>

export interface YouTubeDeps {
  /** The yt-dlp to run, or null when it isn't installed. Checked on every add, so installing it needs no restart. */
  ytDlp: () => string | null
  /** Each import writes its captions to a fresh folder here and deletes it after. */
  tmpDir: string
  /** What `addSuggestedChannels` adds; tests pass channels the fake yt-dlp knows. */
  channels?: readonly SuggestedChannel[]
  /** Called when an import ends ready, so the plans' clips are matched again. */
  sourcesChanged?: () => void
}

export const defaultYouTubeDeps = (): YouTubeDeps => ({ ytDlp: () => findYtDlp(existsSync), tmpDir: tmpdir() })

/** FTS candidates ranked again by caption kind and clip length. */
const CANDIDATES = 50
const PAD_BEFORE_MS = 500
const PAD_AFTER_MS = 700
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/u

/** Imports a source row's captions with yt-dlp and settles once the row is ready (true) or failed. */
export async function ingestYouTube(
  ctx: ServiceContext,
  tmpDir: string,
  { sourceId, ytDlp, url, auto, language }: { sourceId: string; ytDlp: string; url: string; auto: boolean; language: string },
): Promise<boolean> {
  const progress = (phase: 'download' | 'parse', status: 'running' | 'ok' | 'failed', done = 0, total = 0) =>
    ctx.emit({ type: 'library.progress', sourceId, phase, done, total, status })
  const dir = await mkdtemp(join(tmpDir, 'allemni-yt-'))
  try {
    progress('download', 'running')
    const { code, stderr } = await runYtDlp(ytDlp, YTDLP_ARGS(url, dir, auto, language), {})
    // yt-dlp exits 1 when any video failed (private, removed); whatever it wrote still counts.
    const { note, chunks } = await importCaptions(dir, language)
    if (note.withCaptions === 0) {
      if (code !== 0) console.error(`[youtube] yt-dlp exited ${code}: ${stderr}`)
      await setSourceStatus(ctx.db, sourceId, { status: 'failed', error: code === 0 ? 'no_captions' : 'yt_dlp_failed', note })
      progress('parse', 'failed', 0, note.listed)
      return false
    }
    await insertChunks(ctx.db, sourceId, chunks)
    await setSourceStatus(ctx.db, sourceId, { status: 'ready', items: chunks.length, note })
    progress('parse', 'ok', note.withCaptions, note.listed)
    ctx.indexer.kick()
    return true
  } catch (error) {
    console.error('[youtube] import failed', error)
    await setSourceStatus(ctx.db, sourceId, { status: 'failed', error: 'import_failed' }).catch(() => null)
    progress('parse', 'failed')
    return false
  } finally {
    await rm(dir, { recursive: true, force: true })
    ctx.emit({ type: 'data.changed', scope: 'library' })
  }
}

export function youtubeApi(ctx: ServiceContext, deps: YouTubeDeps): YouTubeApi {
  const ingest = async (sourceId: string, ytDlp: string, url: string, auto: boolean, language: string) => {
    if (await ingestYouTube(ctx, deps.tmpDir, { sourceId, ytDlp, url, auto, language })) deps.sourcesChanged?.()
  }

  async function languageScope(): Promise<{ user: UserRow; scope: LibraryScope & { language: string } }> {
    const user = await requireUser(ctx)
    const scope = await scopeOf(ctx, user)
    if (!scope.language) throw new ApiError('invalid_input', 'YouTube captions need a language plan')
    return { user, scope: { ...scope, language: scope.language } }
  }

  /** A youtube row for the active plan; `failed` is a reason, else it starts indexing. */
  async function createRow(user: UserRow, scope: LibraryScope & { language: string }, url: string, title: string, failed?: string) {
    const source = await createSource(ctx.db, { userId: user.id, goalId: scope.goalId, kind: 'youtube', title, uri: url, language: scope.language })
    const row = await setSourceStatus(ctx.db, source.id, failed ? { status: 'failed', error: failed } : { status: 'indexing' })
    return row ?? source
  }

  /** The suggested channels' imports, one after another so YouTube isn't asked for six channels at once. */
  let queue = Promise.resolve()

  return {
    async addYouTube(i) {
      if (!isYouTubeUrl(i.url)) throw new ApiError('invalid_input', 'Not a YouTube url', ['url: must be on youtube.com or youtu.be'])
      const ytDlp = deps.ytDlp()
      if (!ytDlp) throw new ApiError('not_ready', 'yt_dlp_missing')
      const { user, scope } = await languageScope()
      const source = await createRow(user, scope, i.url, i.url)
      void ingest(source.id, ytDlp, i.url, i.autoCaptions, scope.language)
      return toSourceDTO(source)
    },

    async addSuggestedChannels(i) {
      const { user, scope } = await languageScope()
      const ytDlp = deps.ytDlp()
      const rows = (await listSources(ctx.db, user.id, scope)).filter((r) => r.kind === 'youtube')
      const added: SourceDTO[] = []
      const wanted = suggestedFor(deps.channels ?? SUGGESTED_CHANNELS, i?.level).filter((c) => i?.id === undefined || c.id === i.id)
      for (const channel of wanted) {
        const same = rows.filter((r) => r.uri === channel.url)
        if (same.some((r) => r.status !== 'failed')) continue
        for (const old of same) await deleteSource(ctx.db, user.id, old.id)
        // Without yt-dlp the row still records the choice, so the lesson and the Library can say what is missing.
        const source = await createRow(user, scope, channel.url, channel.title, ytDlp ? undefined : 'yt_dlp_missing')
        if (ytDlp) queue = queue.then(() => ingest(source.id, ytDlp, channel.url, false, scope.language))
        added.push(toSourceDTO(source))
      }
      if (!ytDlp) {
        ctx.emit({ type: 'data.changed', scope: 'library' })
        throw new ApiError('not_ready', 'yt_dlp_missing')
      }
      return added
    },

    async findClips(i) {
      const user = await requireUser(ctx)
      let tsquery: string
      try {
        tsquery = prefixQuery(i.phrase)
      } catch (error) {
        if (error instanceof RangeError) return []
        throw error
      }
      const hits = await textSearch(ctx.db, {
        userId: user.id, scope: await scopeOf(ctx, user), tsquery, kinds: ['youtube'], limit: CANDIDATES,
      })
      return hits
        .flatMap((h) => toClip(h) ?? [])
        .sort((a, b) => Number(a.auto) - Number(b.auto) || a.endMs - a.startMs - (b.endMs - b.startMs))
        .slice(0, i.limit ?? 3)
        .map(padClip)
    },
  }
}

/** A caption cue as a clip of its own line; null when its meta is not a YouTube cue. */
export function toClip(hit: Pick<ChunkHit, 'text' | 'meta'>): ClipDTO | null {
  const { videoId, title, startMs, endMs, auto } = hit.meta
  if (typeof videoId !== 'string' || !VIDEO_ID.test(videoId)) return null
  if (typeof startMs !== 'number' || typeof endMs !== 'number') return null
  return { videoId, title: typeof title === 'string' ? title : '', startMs, endMs, text: hit.text, auto: auto === true }
}

/** Plays a little before and after the cue, so the line is never cut. */
export function padClip<T extends ClipDTO>(clip: T): T {
  return { ...clip, startMs: Math.max(0, clip.startMs - PAD_BEFORE_MS), endMs: clip.endMs + PAD_AFTER_MS }
}
