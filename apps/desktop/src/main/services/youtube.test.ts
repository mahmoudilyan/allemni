import { mkdtemp, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ApiError, type AppEvent, type OnboardingInput, type SuggestedChannel } from '@allemni/contract'
import { getFirstUser, listSources, openDb } from '@allemni/db'
import { describe, expect, it, vi } from 'vitest'
import { FAKE_YT_DLP } from '../library/youtube'
import { createContext } from './context'
import { createApi } from './index'
import { youtubeApi } from './youtube'

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'en',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: null,
  minutesPerDay: 20,
}

const fake = join(import.meta.dirname, '../../..', FAKE_YT_DLP)

const channel = (id: string, level: SuggestedChannel['level'] = 'A1'): SuggestedChannel => ({
  id, title: `Kanal ${id}`, url: `https://www.youtube.com/@${id}/videos`, level, why: { en: 'Slow stories.', ar: 'قصص بطيئة.' },
})
const CHANNELS = [channel('kanal'), channel('ikinci', 'A2'), channel('ucuncu', 'B1')]

async function setup(ytDlp: string | null = fake, channels: SuggestedChannel[] = CHANNELS) {
  const db = await openDb({})
  const events: AppEvent[] = []
  let onLibrary = () => {}
  const ctx = await createContext({
    db,
    emit: (e) => {
      events.push(e)
      if (e.type === 'data.changed' && e.scope === 'library') onLibrary()
    },
  })
  await createApi(ctx).completeOnboarding(onboarding)
  const user = await getFirstUser(db)
  if (!user) throw new Error('no user')
  const userId = user.id
  const scope = { goalId: user.activeGoalId, language: 'tr' }
  const tmpDir = await mkdtemp(join(tmpdir(), 'allemni-yt-svc-'))
  let installed = ytDlp
  const api = youtubeApi(ctx, { ytDlp: () => installed, tmpDir, channels })
  /** Adds a source and waits for its background import to finish. */
  async function add(url: string, autoCaptions = false) {
    const imported = new Promise<void>((resolve) => (onLibrary = resolve))
    const source = await api.addYouTube({ url, autoCaptions })
    await imported
    const rows = await listSources(db, userId, scope)
    return { source, row: rows.find((r) => r.id === source.id) }
  }
  /** Every import that started has ended. */
  const idle = () => vi.waitFor(async () => {
    expect((await listSources(db, userId, scope)).filter((r) => r.status === 'indexing')).toEqual([])
  }, { timeout: 15_000, interval: 20 })
  const rows = () => listSources(db, userId, scope)
  const install = (path: string | null) => void (installed = path)
  return { api, add, events, tmpDir, ctx, idle, rows, install }
}

describe('addYouTube', () => {
  it('starts as indexing for the active plan and ends ready with the caption count (Review Focus 4)', async () => {
    const { add, events, tmpDir } = await setup()
    const { source, row } = await add('https://www.youtube.com/@kanal')
    expect(source).toMatchObject({ kind: 'youtube', status: 'indexing', uri: 'https://www.youtube.com/@kanal', language: 'tr', note: null })
    expect(source.planId).not.toBeNull()
    expect(row).toMatchObject({ status: 'ready', items: 3, note: { listed: 3, withCaptions: 2 }, error: null })
    expect(events).toContainEqual(expect.objectContaining({ type: 'library.progress', sourceId: source.id, phase: 'parse', status: 'ok' }))
    expect(await readdir(tmpDir)).toEqual([])
  })

  it('a run that fails part-way still indexes what it wrote', async () => {
    const { add } = await setup()
    const { row } = await add('https://www.youtube.com/@partial')
    expect(row).toMatchObject({ status: 'ready', note: { listed: 3, withCaptions: 2 } })
  })

  it('a run that fails with nothing written leaves the source failed', async () => {
    const { add, events } = await setup()
    const { source, row } = await add('https://www.youtube.com/@broken')
    expect(row).toMatchObject({ status: 'failed', error: 'yt_dlp_failed', items: 0 })
    expect(events).toContainEqual(expect.objectContaining({ type: 'library.progress', sourceId: source.id, status: 'failed' }))
  })

  it('a channel without captions in the plan language fails with a reason', async () => {
    const { add } = await setup()
    const { row } = await add('https://www.youtube.com/@auto', false)
    expect(row).toMatchObject({ status: 'failed', error: 'no_captions', note: { listed: 1, withCaptions: 0 } })
  })

  it('needs yt-dlp installed', async () => {
    const { api } = await setup(null)
    const call = api.addYouTube({ url: 'https://www.youtube.com/@kanal', autoCaptions: false })
    await expect(call).rejects.toBeInstanceOf(ApiError)
    await expect(call).rejects.toMatchObject({ code: 'not_ready', message: 'yt_dlp_missing' })
  })

  it('refuses a url that is not on YouTube even without the schema', async () => {
    const { api } = await setup()
    await expect(api.addYouTube({ url: 'https://example.com/@kanal', autoCaptions: false })).rejects.toMatchObject({ code: 'invalid_input' })
  })
})

describe('findClips', () => {
  it('finds the clip with the phrase, padded around the cue', async () => {
    const { api, add } = await setup()
    await add('https://www.youtube.com/@kanal')
    const [clip] = await api.findClips({ phrase: 'evde kimse' })
    expect(clip).toEqual({ videoId: 'evdeKimse01', title: 'Evde kimse yok', startMs: 19_500, endMs: 23_200, text: 'Evde kimse yok.', auto: false })
  })

  it('prefers captions a person wrote, then shorter clips', async () => {
    const { api, add } = await setup()
    await add('https://www.youtube.com/@auto', true)
    await add('https://www.youtube.com/@kanal')
    const clips = await api.findClips({ phrase: 'kimse', limit: 5 })
    expect(clips.map((c) => c.videoId)).toEqual(['evdeKimse01', 'otobusGec02', 'autoOnly004'])
    expect(clips[0]?.startMs).toBe(20_000 - 500)
    expect(await api.findClips({ phrase: 'kimse', limit: 1 })).toHaveLength(1)
  })

  it('a removed channel takes its clips with it at once; another channel keeps its own (Review Focus 5)', async () => {
    const { api, add, ctx } = await setup()
    const auto = await add('https://www.youtube.com/@auto', true)
    const kanal = await add('https://www.youtube.com/@kanal')
    expect((await api.findClips({ phrase: 'kimse', limit: 5 })).map((c) => c.videoId)).toContain('evdeKimse01')

    await createApi(ctx).removeSource({ id: kanal.source.id })
    const clips = await api.findClips({ phrase: 'kimse', limit: 5 })
    expect(clips.map((c) => c.videoId)).toEqual(['autoOnly004'])
    expect(auto.row?.status).toBe('ready')
  })

  it('clamps the padded start at zero and finds nothing for punctuation', async () => {
    const { api, add } = await setup()
    await add('https://www.youtube.com/@auto', true)
    expect((await api.findClips({ phrase: 'bugün' }))[0]?.startMs).toBe(0)
    expect(await api.findClips({ phrase: '?!' })).toEqual([])
  })
})

describe('addSuggestedChannels', () => {
  it('adds every suggested channel once, titled, from captions a person wrote', async () => {
    const { api, idle, rows } = await setup()
    const added = await api.addSuggestedChannels()
    expect(added.map((s) => [s.title, s.uri, s.status])).toEqual(CHANNELS.map((c) => [c.title, c.url, 'indexing']))
    await idle()
    expect((await rows()).map((r) => r.status)).toEqual(['ready', 'ready', 'ready'])

    expect(await api.addSuggestedChannels()).toEqual([])
    expect(await rows()).toHaveLength(3)
  })

  it('keeps the channels at or below the level asked for', async () => {
    const { api, idle } = await setup()
    expect((await api.addSuggestedChannels({ level: 'A2' })).map((s) => s.title)).toEqual(['Kanal kanal', 'Kanal ikinci'])
    await idle()
  })

  it('adds just the one channel asked for by id', async () => {
    const { api, idle } = await setup()
    expect((await api.addSuggestedChannels({ id: 'ikinci' })).map((s) => s.title)).toEqual(['Kanal ikinci'])
    await idle()
  })

  it('skips a channel the learner already added by hand', async () => {
    const { api, add, idle } = await setup()
    await add('https://www.youtube.com/@kanal/videos')
    expect((await api.addSuggestedChannels()).map((s) => s.title)).toEqual(['Kanal ikinci', 'Kanal ucuncu'])
    await idle()
  })

  it('without yt-dlp the channels are listed as needing it and the call says so (Review Focus 5)', async () => {
    const { api, rows } = await setup(null)
    const call = api.addSuggestedChannels()
    await expect(call).rejects.toBeInstanceOf(ApiError)
    await expect(call).rejects.toMatchObject({ code: 'not_ready', message: 'yt_dlp_missing' })
    expect((await rows()).map((r) => [r.status, r.error])).toEqual(CHANNELS.map(() => ['failed', 'yt_dlp_missing']))

    // Asking again while it is still missing doesn't pile up rows.
    await expect(api.addSuggestedChannels()).rejects.toMatchObject({ message: 'yt_dlp_missing' })
    expect(await rows()).toHaveLength(3)
  })

  it('once yt-dlp is installed, asking again replaces the failed rows with imports', async () => {
    const { api, idle, rows, install } = await setup(null)
    await api.addSuggestedChannels().catch(() => null)
    install(fake)
    expect(await api.addSuggestedChannels()).toHaveLength(3)
    await idle()
    expect((await rows()).map((r) => r.status)).toEqual(['ready', 'ready', 'ready'])
  })

  it('a channel that cannot be reached fails on its own and is retried by asking again (Review Focus 5)', async () => {
    const { api, idle, rows } = await setup(fake, [channel('broken'), channel('kanal')])
    await api.addSuggestedChannels()
    await idle()
    expect((await rows()).map((r) => [r.title, r.status, r.error]).sort()).toEqual([
      ['Kanal broken', 'failed', 'yt_dlp_failed'],
      ['Kanal kanal', 'ready', null],
    ])
    expect((await api.addSuggestedChannels()).map((s) => s.title)).toEqual(['Kanal broken'])
    await idle()
    expect(await rows()).toHaveLength(2)
  })
})
