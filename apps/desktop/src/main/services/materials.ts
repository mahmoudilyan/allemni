import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { ApiError, type FreeSourceDTO, type FreeSourceId, type SentenceDTO, type AllemniApi } from '@allemni/contract'
import { normalizeTr, prefixQuery } from '@allemni/core'
import {
  type ChunkHit,
  clearDictionary,
  createSource,
  type Db,
  type DictionaryRow,
  deleteSource,
  type LibraryKind,
  type LibraryScope,
  listSources,
  lookup,
  rankOf,
  setSourceStatus,
  textSearch,
  type UserRow,
} from '@allemni/db'
import { importCommonVoice, validatedTsv } from '../library/free/common-voice'
import { type Fetch, type ImportJob, ImportFailure, openStream, readBody } from '../library/free/download'
import { FREQUENCY_FILE, importFrequency } from '../library/free/frequency'
import { importKaikki, KAIKKI_FILE } from '../library/free/kaikki'
import { importTatoeba, TATOEBA_BYTES, type TatoebaMeta, tatoebaAudioUrl } from '../library/free/tatoeba'
import type { ServiceContext } from './context'
import { scopeOf, toSourceDTO } from './library'
import { requireUser } from './user'

type MaterialsApi = Pick<AllemniApi, 'getFreeSources' | 'installFreeSource' | 'cancelFreeSource' | 'addCommonVoice' | 'findSentences' | 'lookupWord'>

export interface MaterialsDeps {
  /** Real fetch, or `fixtureFetch` under `ALLEMNI_FAKE_SOURCES=1`. */
  fetch: Fetch
  /** Downloads land here, one subfolder per import, removed afterwards. */
  workDir: string
  /** The folder dialog; null when the learner cancels it. */
  pickFolder: () => Promise<string | null>
  /** Called when an install ends ready, so the plans' sentences are matched again. */
  sourcesChanged?: () => void
}

/** The free sources are Turkish data, shared by every Turkish plan. */
const FREE_LANG = 'tr'
const PROGRESS_INTERVAL_MS = 250
/** findSentences re-sorts this many text matches by audio and length. */
const SENTENCE_CANDIDATES = 200
const WORD_ENTRIES = 5
const CLIP_TIMEOUT_MS = 20_000
/** A sentence recording is tens of kilobytes; anything far bigger is not one. */
const CLIP_MAX_BYTES = 2 * 1024 * 1024

/** Raw SQL for the queries the repos don't cover; each owns its cleanup or lookup. */
const sqlFor = {
  dropChunks: 'delete from library_chunks where source_id = $1',
  dropLexicon: 'delete from lexicon where lang = $1',
  byForm: 'select * from dictionary_entries where lang = $1 and $2 = any(forms) order by word, id limit $3',
  audioId: `select (c.meta->>'audioId')::bigint as "audioId" from library_chunks c
    join library_sources s on s.id = c.source_id
    where s.kind = 'tatoeba' and s.status = 'ready' and c.meta->>'tatoebaId' = $1 and c.meta->>'audioId' is not null limit 1`,
  cvFolder: `select uri from library_sources where id = $1 and kind = 'common_voice' and status = 'ready'`,
}

interface FreeSource {
  kind: LibraryKind
  title: string
  license: string
  licenseUrl: string
  sizeBytes: number
  uri: string
  run: (job: ImportJob) => Promise<number>
  /** Removes whatever a run of this source wrote, so a failure or a retry starts clean. */
  clear: (db: Db, sourceId: string) => Promise<void>
}

const CATALOG: Record<FreeSourceId, FreeSource> = {
  tatoeba: {
    kind: 'tatoeba',
    title: 'Tatoeba',
    license: 'CC BY 2.0 FR',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0/fr/',
    sizeBytes: TATOEBA_BYTES,
    uri: 'https://tatoeba.org',
    run: importTatoeba,
    clear: async (db, sourceId) => void (await db.$client.query(sqlFor.dropChunks, [sourceId])),
  },
  frequency: {
    kind: 'frequency',
    title: 'FrequencyWords',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://github.com/hermitdave/FrequencyWords/blob/master/LICENSE',
    sizeBytes: FREQUENCY_FILE.bytes,
    uri: 'https://github.com/hermitdave/FrequencyWords',
    run: importFrequency,
    clear: async (db) => void (await db.$client.query(sqlFor.dropLexicon, [FREE_LANG])),
  },
  wiktionary: {
    kind: 'wiktionary',
    title: 'Wiktionary (Kaikki)',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    sizeBytes: KAIKKI_FILE.bytes,
    uri: 'https://kaikki.org/dictionary/Turkish/',
    run: importKaikki,
    clear: (db) => clearDictionary(db, FREE_LANG),
  },
}

const FREE_IDS = Object.keys(CATALOG) as FreeSourceId[]
const FREE_SCOPE: LibraryScope = { goalId: null, language: FREE_LANG }

function failureReason(error: unknown, signal: AbortSignal): string {
  if (signal.aborted) return 'cancelled'
  if (error instanceof ImportFailure) return error.reason
  console.warn('[materials] import failed', error)
  return 'failed'
}

export function toSentence(hit: Pick<ChunkHit, 'text' | 'meta'>): SentenceDTO {
  const meta = hit.meta as unknown as TatoebaMeta
  return { id: meta.tatoebaId, text: hit.text, translations: meta.translations, audio: meta.audio, url: `https://tatoeba.org/sentences/show/${meta.tatoebaId}` }
}

/** Tatoeba sentences with the phrase in `scope`, ones with a recording first, then shorter; none for an unsearchable phrase. */
export async function searchSentences(db: Db, userId: string, scope: LibraryScope, phrase: string): Promise<{ chunkId: string; sentence: SentenceDTO }[]> {
  let tsquery: string
  try {
    tsquery = prefixQuery(phrase)
  } catch {
    return []
  }
  const hits = await textSearch(db, { userId, scope, tsquery, kinds: ['tatoeba'], limit: SENTENCE_CANDIDATES })
  return hits
    .map((h) => ({ chunkId: h.chunkId, sentence: toSentence(h) }))
    .sort((a, b) => Number(b.sentence.audio) - Number(a.sentence.audio) || a.sentence.text.length - b.sentence.text.length || a.sentence.id - b.sentence.id)
}

/** Where the protocol finds a Tatoeba sentence's audio; null when it has none. */
export async function tatoebaAudioId(db: Db, sentenceId: number): Promise<number | null> {
  const { rows } = await db.$client.query<{ audioId: number }>(sqlFor.audioId, [String(sentenceId)])
  return rows[0] ? Number(rows[0].audioId) : null
}

/** Fetches a Tatoeba sentence's audio from Tatoeba for the protocol to cache. */
export function tatoebaClipFetcher(db: Db, fetch: Fetch): (sentenceId: number) => Promise<Uint8Array | null> {
  return async (sentenceId) => {
    const audioId = await tatoebaAudioId(db, sentenceId)
    if (audioId === null) return null
    const signal = AbortSignal.timeout(CLIP_TIMEOUT_MS)
    const { body } = await openStream(fetch, tatoebaAudioUrl(audioId), signal)
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of readBody(body, signal)) {
      size += chunk.byteLength
      if (size > CLIP_MAX_BYTES) return null
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  }
}

/** A ready Common Voice source's corpus folder, which its clips are served from. */
export async function commonVoiceFolder(db: Db, sourceId: string): Promise<string | null> {
  const { rows } = await db.$client.query<{ uri: string | null }>(sqlFor.cvFolder, [sourceId]).catch(() => ({ rows: [] }))
  return rows[0]?.uri ?? null
}

/** Without main's dialog there is no folder to pick, so Common Voice can't be added. */
const defaultDeps = (): MaterialsDeps => ({ fetch, workDir: join(tmpdir(), 'allemni', 'free-sources'), pickFolder: async () => null })

export function materialsApi(ctx: ServiceContext, overrides: Partial<MaterialsDeps> = {}): MaterialsApi {
  const deps = { ...defaultDeps(), ...overrides }
  /** One free-source install at a time; `finished` settles once its row is final. */
  let running: { id: FreeSourceId; controller: AbortController; finished: Promise<void> } | null = null
  let recovery: Promise<void> | undefined

  const progress = (sourceId: string) => {
    let lastEmit = -Infinity
    return (phase: 'download' | 'parse', done: number, total: number) => {
      const now = ctx.clock().getTime()
      if (now - lastEmit < PROGRESS_INTERVAL_MS) return
      lastEmit = now
      ctx.emit({ type: 'library.progress', sourceId, phase, done, total, status: 'running' })
    }
  }

  /** Imports that were running when the app quit are failed and cleaned once, before anything reads them. */
  function recover(userId: string): Promise<void> {
    recovery ??= (async () => {
      for (const row of await listSources(ctx.db, userId, FREE_SCOPE)) {
        if (row.status !== 'indexing' && row.status !== 'queued') continue
        const free = FREE_IDS.find((id) => CATALOG[id].kind === row.kind)
        await (free ? CATALOG[free].clear(ctx.db, row.id) : ctx.db.$client.query(sqlFor.dropChunks, [row.id]))
        await setSourceStatus(ctx.db, row.id, { status: 'failed', error: 'interrupted' })
      }
    })()
    return recovery
  }

  async function freeSources(user: UserRow): Promise<FreeSourceDTO[]> {
    await recover(user.id)
    const rows = await listSources(ctx.db, user.id, FREE_SCOPE)
    return FREE_IDS.map((id) => {
      const { kind, title, license, licenseUrl, sizeBytes } = CATALOG[id]
      const row = rows.find((r) => r.kind === kind)
      const status = running?.id === id ? 'running' : row?.status === 'ready' ? 'ready' : row?.status === 'failed' ? 'failed' : 'idle'
      return { id, title, license, licenseUrl, sizeBytes, installed: row?.status === 'ready', status, error: status === 'failed' ? row?.error ?? null : null }
    })
  }

  async function runImport(id: FreeSourceId, sourceId: string, controller: AbortController): Promise<void> {
    const free = CATALOG[id]
    const { signal } = controller
    await mkdir(deps.workDir, { recursive: true })
    const workDir = await mkdtemp(join(deps.workDir, `${id}-`))
    const report = progress(sourceId)
    try {
      report('download', 0, free.sizeBytes)
      const items = await free.run({ db: ctx.db, sourceId, fetch: deps.fetch, signal, workDir, progress: report })
      if (signal.aborted) throw new ImportFailure('cancelled')
      await setSourceStatus(ctx.db, sourceId, { status: 'ready', items })
      ctx.emit({ type: 'library.progress', sourceId, phase: 'parse', done: items, total: items, status: 'ok' })
      deps.sourcesChanged?.()
    } catch (error) {
      await free.clear(ctx.db, sourceId)
      await setSourceStatus(ctx.db, sourceId, { status: 'failed', error: failureReason(error, signal), items: 0 })
      ctx.emit({ type: 'library.progress', sourceId, phase: 'parse', done: 0, total: 0, status: 'failed' })
    } finally {
      await rm(workDir, { recursive: true, force: true })
    }
  }

  return {
    async getFreeSources() {
      return freeSources(await requireUser(ctx))
    },

    async installFreeSource({ id }) {
      const user = await requireUser(ctx)
      await recover(user.id)
      if (running) throw new ApiError('not_ready', `${running.id} is still installing`)
      const free = CATALOG[id]
      const controller = new AbortController()
      let finish: () => void = () => {}
      const job = { id, controller, finished: new Promise<void>((resolve) => (finish = resolve)) }
      running = job
      try {
        for (const old of (await listSources(ctx.db, user.id, FREE_SCOPE)).filter((r) => r.kind === free.kind)) {
          await free.clear(ctx.db, old.id)
          await deleteSource(ctx.db, user.id, old.id)
        }
        const source = await createSource(ctx.db, {
          userId: user.id, goalId: null, kind: free.kind, title: free.title, uri: free.uri, language: FREE_LANG, license: free.license,
        })
        await setSourceStatus(ctx.db, source.id, { status: 'indexing' })
        void runImport(id, source.id, controller)
          .catch((error: unknown) => console.error('[materials] import bookkeeping failed', error))
          .finally(() => {
            running = null
            finish()
            ctx.emit({ type: 'data.changed', scope: 'library' })
          })
      } catch (error) {
        running = null
        finish()
        throw error
      }
      return freeSources(user)
    },

    async cancelFreeSource({ id }) {
      const user = await requireUser(ctx)
      if (running?.id === id) {
        const job = running
        job.controller.abort()
        await job.finished
      }
      return freeSources(user)
    },

    async addCommonVoice() {
      const user = await requireUser(ctx)
      await recover(user.id)
      const folder = await deps.pickFolder()
      if (folder === null) throw new ApiError('invalid_input', 'No folder chosen')
      if (!existsSync(validatedTsv(folder))) throw new ApiError('invalid_input', 'Not a Common Voice folder: validated.tsv is missing')
      const lang = /^[a-z]{2,3}$/.test(basename(folder)) ? basename(folder) : FREE_LANG
      const created = await createSource(ctx.db, {
        userId: user.id, goalId: null, kind: 'common_voice', title: `Common Voice (${basename(dirname(folder))})`, uri: folder, language: lang, license: 'CC0',
      })
      const row = await setSourceStatus(ctx.db, created.id, { status: 'indexing' })
      void importCommonVoice(ctx.db, created.id, folder)
        .then(
          (items) => setSourceStatus(ctx.db, created.id, { status: 'ready', items }),
          async (error: unknown) => {
            await ctx.db.$client.query(sqlFor.dropChunks, [created.id])
            await setSourceStatus(ctx.db, created.id, { status: 'failed', error: failureReason(error, new AbortController().signal) })
          },
        )
        .catch((error: unknown) => console.error('[materials] Common Voice bookkeeping failed', error))
        .finally(() => ctx.emit({ type: 'data.changed', scope: 'library' }))
      return toSourceDTO(row ?? created)
    },

    async findSentences({ phrase, limit = 5 }) {
      const user = await requireUser(ctx)
      return (await searchSentences(ctx.db, user.id, await scopeOf(ctx, user), phrase)).slice(0, limit).map((s) => s.sentence)
    },

    async lookupWord({ word }) {
      await requireUser(ctx)
      const norm = normalizeTr(word)
      let entries: DictionaryRow[] = await lookup(ctx.db, FREE_LANG, norm, WORD_ENTRIES)
      if (entries.length === 0) entries = (await ctx.db.$client.query<DictionaryRow>(sqlFor.byForm, [FREE_LANG, norm, WORD_ENTRIES])).rows
      const head = entries[0]?.word ?? norm
      return { word: head, rank: await rankOf(ctx.db, FREE_LANG, normalizeTr(head)), entries: entries.map((e) => ({ pos: e.pos, glosses: e.glosses })) }
    },
  }
}
