import { mkdir, mkdtemp, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ApiError, type AppEvent, type FreeSourceDTO, type FreeSourceId, type OnboardingInput } from '@allemni/contract'
import { openDb } from '@allemni/db'
import { describe, expect, it, vi } from 'vitest'
import { type Fetch, fixtureFetch } from '../library/free/download'
import { createContext } from './context'
import { createApi } from './index'
import { commonVoiceFolder, materialsApi, tatoebaAudioId, tatoebaClipFetcher } from './materials'

const NOW = new Date('2026-11-12T09:00:00Z')
const FIXTURES = join(import.meta.dirname, '../../../e2e/fixtures/library')
const KAIKKI = 'https://kaikki.org/dictionary/Turkish/kaikki.org-dictionary-Turkish.jsonl'

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'en',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: null,
  minutesPerDay: 20,
}

async function setup(a: { fetch?: Fetch; folder?: string | null } = {}) {
  const db = await openDb({})
  const events: AppEvent[] = []
  const ctx = await createContext({ db, clock: () => NOW, emit: (e) => void events.push(e) })
  await createApi(ctx).completeOnboarding(onboarding)
  const workDir = await mkdtemp(join(tmpdir(), 'allemni-materials-'))
  const api = materialsApi(ctx, { fetch: a.fetch ?? fixtureFetch(FIXTURES), workDir, pickFolder: async () => a.folder ?? null })
  const count = async (table: 'dictionary_entries' | 'library_chunks' | 'lexicon') =>
    (await db.$client.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]?.n
  return { db, api, events, workDir, count }
}

type Api = ReturnType<typeof materialsApi>

async function settled(api: Api, id: FreeSourceId): Promise<FreeSourceDTO> {
  let source: FreeSourceDTO | undefined
  await vi.waitFor(async () => {
    source = (await api.getFreeSources()).find((s) => s.id === id)
    expect(source?.status).toMatch(/ready|failed/)
  }, { timeout: 15_000, interval: 20 })
  if (!source) throw new Error('unreachable')
  return source
}

async function install(api: Api, id: FreeSourceId): Promise<FreeSourceDTO> {
  await api.installFreeSource({ id })
  return settled(api, id)
}

/** Serves the fixtures, except Kaikki: `lines` generated entries, then the stream hangs open or drops. */
function kaikkiStream(a: { lines: number; then: 'hang' | 'drop' }): Fetch {
  const fixtures = fixtureFetch(FIXTURES)
  return async (url, init) => {
    if (url !== KAIKKI) return fixtures(url, init)
    const line = (i: number) => `${JSON.stringify({ word: `kelime${i}`, pos: 'noun', senses: [{ glosses: [`word ${i}`] }] })}\n`
    const enc = new TextEncoder()
    let next = 0
    // Pulled one chunk at a time, so the drop happens after the earlier lines were read, as on a real connection.
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (next < a.lines) {
          c.enqueue(enc.encode(Array.from({ length: 500 }, (_, j) => line(next + j)).join('')))
          next += 500
        } else if (a.then === 'drop') c.error(new TypeError('socket hang up'))
        else return new Promise(() => {})
      },
    })
    return new Response(body, { headers: { 'content-length': '462889173' } })
  }
}

describe('free sources', () => {
  it('lists every free source with its licence and size before anything is installed', async () => {
    const { api } = await setup()
    const sources = await api.getFreeSources()
    expect(sources.map((s) => [s.id, s.license, s.installed, s.status])).toEqual([
      ['tatoeba', 'CC BY 2.0 FR', false, 'idle'],
      ['frequency', 'CC BY-SA 4.0', false, 'idle'],
      ['wiktionary', 'CC BY-SA 4.0', false, 'idle'],
    ])
    expect(sources.find((s) => s.id === 'wiktionary')?.sizeBytes).toBe(462_889_173)
    expect(sources.every((s) => s.licenseUrl.startsWith('https://'))).toBe(true)
  })

  it('imports Tatoeba with translations and audio, and findSentences puts the shortest sentence with audio first', async () => {
    const { db, api, events, count, workDir } = await setup()
    const tatoeba = await install(api, 'tatoeba')
    expect(tatoeba).toMatchObject({ installed: true, status: 'ready', error: null })
    expect(await count('library_chunks')).toBe(20)
    expect(await readdir(workDir)).toEqual([])
    expect(events).toContainEqual({ type: 'data.changed', scope: 'library' })
    expect(events.some((e) => e.type === 'library.progress' && e.phase === 'download' && e.status === 'running')).toBe(true)

    const sentences = await api.findSentences({ phrase: 'ev', limit: 10 })
    expect(sentences.map((s) => s.text)).toEqual(['Evde kimse yok.', 'Evler çok büyük.', 'Bu ev bizim evimiz, gel otur.'])
    expect(sentences[0]).toEqual({
      id: 1001,
      text: 'Evde kimse yok.',
      translations: { en: "There's nobody at home.", ar: 'لا أحد في المنزل.' },
      audio: true,
      url: 'https://tatoeba.org/sentences/show/1001',
    })
    expect(sentences[1]).toMatchObject({ id: 1004, translations: { en: 'The houses are very big.' }, audio: false })

    const audio = await api.findSentences({ phrase: 'merhaba', limit: 10 })
    expect(audio).toMatchObject([{ id: 1005, audio: true }])
    expect(await tatoebaAudioId(db, 1001)).toBe(9001)
    expect(await tatoebaAudioId(db, 1004)).toBeNull()

    const asked: string[] = []
    const fetchClip = tatoebaClipFetcher(db, async (url) => (asked.push(url), new Response(new Uint8Array([7, 7]))))
    expect(await fetchClip(1001)).toEqual(Buffer.from([7, 7]))
    expect(await fetchClip(1004)).toBeNull()
    expect(asked).toEqual(['https://tatoeba.org/audio/download/9001'])

    const huge = tatoebaClipFetcher(db, async () => new Response(new Uint8Array(3 * 1024 * 1024)))
    expect(await huge(1001)).toBeNull()
  })

  it('lookupWord finds the headword through an inflected form, with its frequency rank', async () => {
    const { api } = await setup()
    await install(api, 'frequency')
    expect(await install(api, 'wiktionary')).toMatchObject({ status: 'ready', installed: true })

    expect(await api.lookupWord({ word: 'evler' })).toEqual({ word: 'ev', rank: 3, entries: [{ pos: 'noun', glosses: ['house', 'home', 'household'] }] })
    expect(await api.lookupWord({ word: 'Kahve' })).toEqual({ word: 'kahve', rank: 4, entries: [{ pos: 'noun', glosses: ['coffee'] }] })
    expect(await api.lookupWord({ word: 'bilinmeyen' })).toEqual({ word: 'bilinmeyen', rank: null, entries: [] })
    // Kaikki's declension-table markers are not forms of the word.
    expect((await api.lookupWord({ word: 'no-table-tags' })).entries).toEqual([])
  })

  it('cancelling Kaikki part-way marks it failed and keeps no dictionary rows, and trying again starts clean', async () => {
    let hang = true
    const hanging = kaikkiStream({ lines: 10_000, then: 'hang' })
    const fixtures = fixtureFetch(FIXTURES)
    const { api, count } = await setup({ fetch: (url, init) => (hang ? hanging : fixtures)(url, init) })
    await api.installFreeSource({ id: 'wiktionary' })
    expect((await api.getFreeSources()).find((s) => s.id === 'wiktionary')?.status).toBe('running')
    await vi.waitFor(async () => expect(await count('dictionary_entries')).toBe(10_000), { timeout: 15_000, interval: 20 })

    await api.cancelFreeSource({ id: 'wiktionary' })
    expect(await settled(api, 'wiktionary')).toMatchObject({ status: 'failed', error: 'cancelled', installed: false })
    expect(await count('dictionary_entries')).toBe(0)

    hang = false
    expect(await install(api, 'wiktionary')).toMatchObject({ status: 'ready', error: null, installed: true })
    expect(await count('dictionary_entries')).toBe(4)
  })

  it('a dropped connection mid-stream marks Kaikki failed with network and keeps no rows; the next install succeeds', async () => {
    let drop = true
    const dropping = kaikkiStream({ lines: 6_000, then: 'drop' })
    const fixtures = fixtureFetch(FIXTURES)
    const { api, count } = await setup({ fetch: (url, init) => (drop ? dropping : fixtures)(url, init) })
    expect(await install(api, 'wiktionary')).toMatchObject({ status: 'failed', error: 'network' })
    expect(await count('dictionary_entries')).toBe(0)

    drop = false
    expect(await install(api, 'wiktionary')).toMatchObject({ status: 'ready', error: null, installed: true })
    expect(await count('dictionary_entries')).toBe(4)
  })

  it('runs one install at a time', async () => {
    const { api } = await setup({ fetch: kaikkiStream({ lines: 500, then: 'hang' }) })
    await api.installFreeSource({ id: 'wiktionary' })
    const busy = await api.installFreeSource({ id: 'tatoeba' }).catch((e: unknown) => e)
    expect(busy).toBeInstanceOf(ApiError)
    expect((busy as ApiError).code).toBe('not_ready')
    await api.cancelFreeSource({ id: 'wiktionary' })
    await settled(api, 'wiktionary')
  })

  it('a failed Tatoeba import keeps no sentences', async () => {
    const fixtures = fixtureFetch(FIXTURES)
    const { api, count } = await setup({
      fetch: (url, init) => (url.endsWith('ara_sentences.tsv.bz2') ? Promise.reject(new TypeError('fetch failed')) : fixtures(url, init)),
    })
    expect(await install(api, 'tatoeba')).toMatchObject({ status: 'failed', error: 'network' })
    expect(await count('library_chunks')).toBe(0)
    expect(await api.findSentences({ phrase: 'ev', limit: 10 })).toEqual([])
  })
})

describe('Common Voice', () => {
  async function corpus(): Promise<string> {
    const folder = join(await mkdtemp(join(tmpdir(), 'cv-corpus-')), 'tr')
    await mkdir(join(folder, 'clips'), { recursive: true })
    await writeFile(join(folder, 'validated.tsv'), [
      'client_id\tpath\tsentence_id\tsentence\tup_votes',
      'a\tcommon_voice_tr_1.mp3\tx1\tEvde kimse yok mu?\t2',
      'b\tcommon_voice_tr_2.mp3\tx2\tKedi uyuyor.\t3',
    ].join('\n'))
    return folder
  }

  it('indexes validated.tsv in place without copying clips, and serves clips from that folder once ready', async () => {
    const folder = await corpus()
    const { db, api } = await setup({ folder })
    const source = await api.addCommonVoice()
    expect(source).toMatchObject({ kind: 'common_voice', uri: folder, license: 'CC0', language: 'tr', planId: null })
    await vi.waitFor(async () => expect(await commonVoiceFolder(db, source.id)).toBe(folder), { timeout: 5_000, interval: 20 })
    expect(await readdir(join(folder, 'clips'))).toEqual([])
  })

  it('refuses a folder without validated.tsv, and a cancelled dialog', async () => {
    const empty = await mkdtemp(join(tmpdir(), 'not-cv-'))
    const { api } = await setup({ folder: empty })
    await expect(api.addCommonVoice()).rejects.toMatchObject({ code: 'invalid_input' })
    const { api: cancelled } = await setup({ folder: null })
    await expect(cancelled.addCommonVoice()).rejects.toMatchObject({ code: 'invalid_input' })
  })
})
