import { copyFile, mkdtemp, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppEvent, OnboardingInput, SourceDTO } from '@allemni/contract'
import { chunksMissingEmbedding, getFirstUser, openDb, setEmbeddings } from '@allemni/db'
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest'
import { type EmbedStatus, NO_EMBEDDER } from '../embed/embedder'
import { createContext, type ServiceContext } from './context'
import { createApi } from './index'
import { findPassages, libraryApi } from './library'

const NOW = new Date('2026-11-12T09:00:00Z')
const FIXTURES = join(import.meta.dirname, '../../../e2e/fixtures/library')
const PUBLIC = '203.0.113.7'

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud', locale: 'ar', timeZone: 'Europe/Istanbul', targetLevel: 'A2', deadline: null, minutesPerDay: 20,
}

/** Every text gets the same unit vector: enough to prove the vector half of the search ran. */
function fakeEmbedder() {
  let status: EmbedStatus = 'not_downloaded'
  return {
    ...NO_EMBEDDER,
    status: () => status,
    embed: vi.fn(async (texts: string[]) => texts.map(() => unit())),
    setStatus: (s: EmbedStatus) => (status = s),
  }
}

function unit(): Float32Array {
  const v = new Float32Array(384)
  v[0] = 1
  return v
}

async function embedEverything(ctx: ServiceContext): Promise<void> {
  const pending = await chunksMissingEmbedding(ctx.db, 1_000)
  await setEmbeddings(ctx.db, pending.map((c) => ({ id: c.id, vector: Array.from(unit()) })))
}

describe('library service', { timeout: 30_000 }, () => {
  let dir: string
  let picked: string[]
  let events: AppEvent[]
  let embedder: ReturnType<typeof fakeEmbedder>
  let kick: Mock<() => void>
  let ctx: ServiceContext
  let library: ReturnType<typeof libraryApi>
  let fetch: Mock<(url: string, init: RequestInit) => Promise<Response>>

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'allemni-library-'))
    picked = []
    events = []
    embedder = fakeEmbedder()
    kick = vi.fn<() => void>()
    const base = await createContext({ db: await openDb({}), clock: () => NOW, embedder, emit: (e) => events.push(e) })
    ctx = { ...base, indexer: { kick, stop: async () => {} } }
    await createApi(ctx).completeOnboarding(onboarding)
    fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response('<html><head><title>Gün</title></head><body><article><p>Simit ve çay ile güzel bir kahvaltı yaptık. Evden çıkmadan önce gazete okuduk ve uzun uzun sohbet ettik.</p></article></body></html>'))
    library = libraryApi(ctx, {
      pickFiles: async () => picked,
      fetch,
      resolve: async (host) => (host === 'blog.example' ? [PUBLIC] : ['127.0.0.1']),
    })
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  async function settled(): Promise<SourceDTO[]> {
    let sources: SourceDTO[] = []
    await vi.waitFor(async () => {
      sources = await library.listSources()
      expect(sources.every((s) => s.status === 'ready' || s.status === 'failed')).toBe(true)
    })
    return sources
  }

  async function addFile(name: string, text?: string): Promise<SourceDTO> {
    const path = join(dir, name)
    if (text === undefined) await copyFile(join(FIXTURES, name), path)
    else await writeFile(path, text)
    picked = [path]
    const [source] = await library.addFiles()
    if (!source) throw new Error('no source')
    return source
  }

  it('adds a file as indexing, then makes it searchable for the active plan', async () => {
    const added = await addFile('notes.md')
    const state = await createApi(ctx).getAppState()
    expect(added).toMatchObject({ kind: 'file', title: 'notes', status: 'indexing', planId: state.activePlanId, language: 'tr' })

    const [ready] = await settled()
    expect(ready).toMatchObject({ id: added.id, status: 'ready', error: null })
    expect(ready?.items).toBeGreaterThan(0)
    expect(kick).toHaveBeenCalled()
    expect(events).toContainEqual({ type: 'data.changed', scope: 'library' })
    expect(events).toContainEqual(expect.objectContaining({ type: 'library.progress', sourceId: added.id, phase: 'parse', status: 'ok' }))

    // Review Focus 1: `ev` finds its suffixed forms, and without a model the search says it was text only.
    const result = await library.searchLibrary({ query: 'ev', limit: 10 })
    expect(result.mode).toBe('text')
    expect(result.hits.map((h) => h.text).join(' ')).toContain('Evde kimse yok. Evler büyük.')
    expect(result.hits[0]).toMatchObject({ sourceId: added.id, sourceTitle: 'notes', kind: 'file' })
    expect((await library.searchLibrary({ query: 'ISTANBUL', limit: 10 })).hits).toHaveLength(1)
  })

  it('searches in hybrid mode once the model is ready and chunks are embedded', async () => {
    await addFile('notes.md')
    await settled()
    embedder.setStatus('ready')
    // Ready, but nothing embedded yet: still text.
    expect((await library.searchLibrary({ query: 'ev', limit: 10 })).mode).toBe('text')
    await embedEverything(ctx)
    const result = await library.searchLibrary({ query: 'ev', limit: 10 })
    expect(result.mode).toBe('hybrid')
    expect(embedder.embed).toHaveBeenCalledWith(['ev'], 'query')
    expect(result.hits[0]?.text).toContain('Evde kimse yok')
  })

  it('removing a source drops its hits at once and keeps the others (Review Focus 5)', async () => {
    const notes = await addFile('notes.md')
    const other = await addFile('other.md', 'Ev çok sıcak. Kapıyı kapat.')
    await settled()
    embedder.setStatus('ready')
    await embedEverything(ctx)
    const user = await getFirstUser(ctx.db)
    if (!user) throw new Error('no user')

    expect(new Set((await library.searchLibrary({ query: 'ev', limit: 10 })).hits.map((h) => h.sourceId))).toEqual(new Set([notes.id, other.id]))

    const left = await library.removeSource({ id: notes.id })
    expect(left.map((s) => s.id)).toEqual([other.id])
    expect(events.at(-1)).toEqual({ type: 'data.changed', scope: 'library' })
    const after = await library.searchLibrary({ query: 'ev', limit: 10 })
    expect(after.hits.map((h) => h.sourceId)).toEqual([other.id])
    const passages = await findPassages(ctx, user, 'ev', 3)
    expect(passages).toEqual([{ sourceTitle: 'other', text: 'Ev çok sıcak. Kapıyı kapat.' }])
  })

  it('a removed source is gone; removing it again is not found', async () => {
    const notes = await addFile('notes.md')
    await settled()
    await library.removeSource({ id: notes.id })
    await expect(library.removeSource({ id: notes.id })).rejects.toMatchObject({ code: 'not_found' })
  })

  it('a file that cannot be read leaves the source failed, with the reason and no chunks', async () => {
    const broken = await addFile('broken.pdf', 'this is not a pdf, evde kimse yok')
    const big = join(dir, 'big.txt')
    await writeFile(big, '')
    await truncate(big, 21 * 1024 * 1024)
    picked = [big]
    const [tooBig] = await library.addFiles()

    const sources = await settled()
    expect(sources.find((s) => s.id === broken.id)).toMatchObject({ status: 'failed', items: 0, error: expect.any(String) })
    expect(sources.find((s) => s.id === tooBig?.id)).toMatchObject({ status: 'failed', items: 0, error: 'too_large' })
    expect(events).toContainEqual(expect.objectContaining({ type: 'library.progress', sourceId: broken.id, status: 'failed' }))
    expect((await library.searchLibrary({ query: 'evde', limit: 10 })).hits).toEqual([])
  })

  it('adds a web page from its article text', async () => {
    const added = await library.addWebPage({ url: 'https://blog.example/kahvalti' })
    expect(added).toMatchObject({ kind: 'web', uri: 'https://blog.example/kahvalti', status: 'indexing' })
    const [ready] = await settled()
    expect(ready).toMatchObject({ status: 'ready', title: 'blog.example/kahvalti' })
    expect((await library.searchLibrary({ query: 'simit', limit: 10 })).hits[0]?.text).toContain('Simit ve çay')
  })

  it('a web page on a private address fails without being fetched', async () => {
    await library.addWebPage({ url: 'http://router.local/' })
    const [failed] = await settled()
    expect(failed).toMatchObject({ status: 'failed', error: 'blocked_host' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('cancelling the file dialog adds nothing', async () => {
    expect(await library.addFiles()).toEqual([])
    expect(await library.listSources()).toEqual([])
  })

  it('createApi serves the library methods', async () => {
    expect(await createApi(ctx).listSources()).toEqual([])
  })
})
