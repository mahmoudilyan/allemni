import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type OnboardingInput, type SuggestedChannel } from '@allemni/contract'
import { normalizeTr } from '@allemni/core'
import { type ChunkMeta, createSource, deleteSource, getFirstUser, insertChunks, type LibraryKind, openDb, setSourceStatus } from '@allemni/db'
import { describe, expect, it, vi } from 'vitest'
import { FAKE_YT_DLP } from '../library/youtube'
import { createContext } from './context'
import { createServices } from './index'
import { matchJourney, nodePhrases } from './journey'

const NOW = new Date('2026-11-14T09:00:00Z')
const FAKE = join(import.meta.dirname, '../../..', FAKE_YT_DLP)
/** An A1 vocabulary topic whose first item is `ev` (home). */
const EV = 'tr.a1.vocab_set.city-places'

const onboarding: OnboardingInput = { displayName: 'Mahmoud', locale: 'en', timeZone: 'Europe/Istanbul', targetLevel: 'A2', deadline: null, minutesPerDay: 20 }
const channel = (id: string, level: SuggestedChannel['level']): SuggestedChannel => ({
  id, title: `Kanal ${id}`, url: `https://www.youtube.com/@${id}/videos`, level, why: { en: 'Slow.', ar: 'بطيء.' },
})
const CHANNELS = [channel('kanal', 'A1'), channel('ileri', 'B1')]

const cue = (text: string, videoId: string, startMs: number, endMs: number, auto = false) => ({ text, meta: { videoId, title: `Video ${videoId}`, startMs, endMs, auto } })
const sentence = (text: string, tatoebaId: number, audio = false) => ({ text, meta: { tatoebaId, translations: { en: `(${text})` }, audio } })

/** Captions and sentences as the importers store them, for a learner with an A2 plan. */
async function world() {
  const db = await openDb({})
  const ctx = await createContext({ db, clock: () => NOW })
  const tmpDir = await mkdtemp(join(tmpdir(), 'allemni-journey-'))
  const { api } = createServices(ctx, { youtube: { ytDlp: () => FAKE, tmpDir, channels: CHANNELS }, journey: { rematchMs: 10 } })
  const state = await api.completeOnboarding(onboarding)
  const goalId = state.activePlanId ?? ''
  const user = await getFirstUser(db)
  const userId = user?.id ?? ''
  async function source(kind: LibraryKind, uri: string, chunks: { text: string; meta: ChunkMeta }[]) {
    const row = await createSource(db, { userId, goalId: null, kind, title: uri, uri, language: 'tr' })
    await insertChunks(db, row.id, chunks.map((c, ord) => ({ ord, text: c.text, norm: normalizeTr(c.text), meta: c.meta })))
    await setSourceStatus(db, row.id, { status: 'ready', items: chunks.length })
    return row.id
  }
  const a1 = await source('youtube', CHANNELS[0]?.url ?? '', [
    cue('Evde kimse yok.', 'evdeKimse01', 1_000, 3_500),
    // The same video again, but too long a line to repeat: the video's other cue is its pick.
    cue('Ev çok güzel, bahçesi de büyük ve çok eski.', 'evdeKimse01', 5_000, 14_000),
    cue('Devlet dairesi kapalı.', 'devlet00001', 1_000, 3_000),
    cue('Evler büyük.', 'evler000001', 2_000, 5_000),
    cue('Ev!', 'short000001', 2_000, 3_000),
  ])
  const b1 = await source('youtube', CHANNELS[1]?.url ?? '', [cue('Ev burada.', 'b1Channel01', 4_000, 7_000)])
  await source('youtube', 'https://www.youtube.com/@otomatik', [cue('Ev nerede?', 'autoEv00001', 2_000, 4_500, true)])
  await source('tatoeba', 'https://tatoeba.org', [
    sentence('Evde kimse yok.', 1),
    sentence('Ev nerede?', 2, true),
    sentence('Devlet büyük.', 3),
    sentence('Okul nerede?', 4),
    // An A2 topic's word, so lowering the plan to A1 has something to drop.
    sentence('Kira çok yüksek.', 5),
  ])
  return { db, ctx, api, goalId, userId, source, a1, b1 }
}

const ids = (clips: { videoId: string }[]) => clips.map((c) => c.videoId)

// PGlite's cold start plus 116 topics of searches.
describe('journey matcher', { timeout: 60_000 }, () => {
  it('a topic’s phrases are its item and example forms, said on their own, 1 to 6 words', () => {
    expect(nodePhrases({
      items: [{ target: 'ev → evler', gloss: {} }, { target: 'Ali’nin (Ali’s) evi', gloss: {} }, { target: '-lar', gloss: {} }],
      examples: [{ target: 'Evde kimse yok.', gloss: {} }, { target: 'Bu çok uzun bir cümle ve yedi kelimesi var.', gloss: {} }, { target: 'EV', gloss: {} }],
    })).toEqual(['ev', 'evler', 'Ali’nin evi', 'Evde kimse yok'])
  })

  it('stores each topic’s best clips: whole-word matches, one per video, manual and 2-8 s lines and the plan’s level first', async () => {
    const { ctx, api, goalId } = await world()
    const report = vi.fn()
    const result = await matchJourney(ctx, goalId, { channels: CHANNELS, report })
    expect(result.nodes).toBe(116)
    expect(report).toHaveBeenLastCalledWith(116, 116)

    const { clips, sentences } = await api.getLessonMedia({ nodeId: EV })
    expect(ids(clips)).toEqual(['evdeKimse01', 'evler000001', 'b1Channel01'])
    expect(clips[0]).toEqual({ videoId: 'evdeKimse01', title: 'Video evdeKimse01', startMs: 500, endMs: 4_200, text: 'Evde kimse yok.', auto: false, phrase: 'ev' })
    expect(clips.map((c) => c.text).join(' ')).not.toMatch(/Devlet/u)
    // Each of the topic's words in turn: `ev`, then `okul`, then `ev` again.
    expect(sentences.map((s) => s.text)).toEqual(['Ev nerede?', 'Okul nerede?', 'Evde kimse yok.'])
  })

  it('the topic sheet searches deeper: up to 8 clips, a manual line still before an automatic one', async () => {
    const { ctx, api, goalId } = await world()
    await matchJourney(ctx, goalId, { channels: CHANNELS })
    const { clips } = await api.getTopicMedia({ nodeId: EV })
    expect(ids(clips)).toEqual(['evdeKimse01', 'evler000001', 'b1Channel01', 'short000001', 'autoEv00001'])
  })

  it('a lesson reads the stored picks, not a new search; matching again picks up new captions', async () => {
    const { ctx, api, goalId, source } = await world()
    await matchJourney(ctx, goalId, { channels: CHANNELS })
    await source('youtube', 'https://www.youtube.com/@kanal/shorts', [cue('Ev, ev, ev.', 'newClip0001', 1_000, 3_000)])
    expect(ids((await api.getLessonMedia({ nodeId: EV })).clips)).not.toContain('newClip0001')
    expect(ids((await api.getTopicMedia({ nodeId: EV })).clips)).toContain('newClip0001')
    await matchJourney(ctx, goalId, { channels: CHANNELS })
    expect(ids((await api.getLessonMedia({ nodeId: EV })).clips)).toContain('newClip0001')
  })

  it('removing a channel drops its clips at once, and matching again fills the place', async () => {
    const { ctx, api, goalId, userId, db, b1 } = await world()
    await matchJourney(ctx, goalId, { channels: CHANNELS })
    await deleteSource(db, userId, b1)
    expect(ids((await api.getLessonMedia({ nodeId: EV })).clips)).toEqual(['evdeKimse01', 'evler000001'])
    await matchJourney(ctx, goalId, { channels: CHANNELS })
    expect(ids((await api.getLessonMedia({ nodeId: EV })).clips)).toEqual(['evdeKimse01', 'evler000001', 'short000001'])
  })

  it('a topic with nothing to match stores nothing, and the roadmap counts only topics with clips', async () => {
    const { ctx, api, goalId } = await world()
    await matchJourney(ctx, goalId, { channels: CHANNELS })
    expect(await api.getLessonMedia({ nodeId: 'tr.a1.grammar.vowel-harmony-4way' })).toEqual({ clips: [], sentences: [] })
    const nodes = (await api.getRoadmap()).levels.flatMap((l) => l.nodes)
    expect(nodes.find((n) => n.nodeId === EV)?.clips).toBe(3)
    expect(nodes.filter((n) => (n.clips ?? 0) > 0).length).toBeLessThan(nodes.length)
  })

  it('an unknown topic is not_found', async () => {
    const { api } = await world()
    await expect(api.getTopicMedia({ nodeId: 'tr.a1.vocab_set.nope' })).rejects.toMatchObject({ code: 'not_found' })
  })
})

describe('re-matching', { timeout: 60_000 }, () => {
  it('runs again after a source is removed, a channel finishes importing, or the target level changes', async () => {
    const { api, goalId, b1 } = await world()
    const clipsOf = async () => ids((await api.getLessonMedia({ nodeId: EV })).clips)

    await api.removeSource({ id: b1 })
    await vi.waitFor(async () => expect(await clipsOf()).toEqual(['evdeKimse01', 'evler000001', 'short000001']), { timeout: 30_000, interval: 50 })

    // The fake yt-dlp's @lesson channel says "Bir çay, lütfen. Bu cami çok eski.", two words of the alphabet topic.
    const letters = 'tr.a1.pronunciation.alphabet-letters'
    expect((await api.getLessonMedia({ nodeId: letters })).clips).toEqual([])
    await api.addYouTube({ url: 'https://www.youtube.com/@lesson', autoCaptions: false })
    await vi.waitFor(async () => expect(ids((await api.getLessonMedia({ nodeId: letters })).clips)).toEqual(['cayCami0005']), { timeout: 30_000, interval: 50 })

    const renting = 'tr.a2.vocab_set.home-renting'
    expect((await api.getLessonMedia({ nodeId: renting })).sentences).not.toEqual([])
    await api.updatePlan({ id: goalId, targetLevel: 'A1' })
    await vi.waitFor(async () => expect(await api.getLessonMedia({ nodeId: renting })).toEqual({ clips: [], sentences: [] }), {
      timeout: 30_000, interval: 50,
    })
  })
})
