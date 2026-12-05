import { randomUUID } from 'node:crypto'
import type { ClipDTO, OnboardingInput, WatchItemDTO } from '@allemni/contract'
import { createGoal, createUser, getActiveGoal, getFirstUser, openDb, recordEvidence } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createContext } from './context'
import { learningApi } from './learning'
import { plansApi } from './plans'
import { userApi } from './user'
import { type JourneyClip, watchApi } from './watch'

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'en',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: null,
  minutesPerDay: 20,
}

const clip = (videoId: string): ClipDTO => ({ videoId, title: `Video ${videoId}`, startMs: 1000, endMs: 4000, text: `Evde ${videoId}`, auto: false })

/**
 * A learner with one topic being learned, one mastered and the rest still ahead.
 * `picks` builds the matcher's stored clips from those topics.
 */
async function setup(picks: (n: { learning: string; mastered: string; next: string; a2: string }) => JourneyClip[]) {
  let now = new Date('2026-11-14T08:00:00Z')
  const ctx = await createContext({ db: await openDb({}), clock: () => now })
  await userApi(ctx).completeOnboarding(onboarding)
  const user = await getFirstUser(ctx.db)
  if (!user?.activeGoalId) throw new Error('no plan')
  const goalId = user.activeGoalId
  const { graph } = await ctx.graph()
  const roadmap = (await learningApi(ctx).getRoadmap()).levels
  const a1 = roadmap.find((l) => l.level === 'A1')?.nodes ?? []
  const mastered = graph.nodes.find((n) => n.type === 'can_do' && n.level === 'A1')
  const learning = a1.find((n) => n.nodeId !== mastered?.id && n.type !== 'can_do')
  const next = [...a1].reverse().find((n) => n.nodeId !== mastered?.id && n.nodeId !== learning?.nodeId && n.type !== 'can_do')
  const a2 = roadmap.find((l) => l.level === 'A2')?.nodes[0]
  if (!mastered || !learning || !next || !a2) throw new Error('seed is missing a topic')
  const evidence = (nodeId: string, correct: boolean) =>
    recordEvidence(ctx.db, { id: randomUUID(), userId: user.id, nodeId, source: 'task', correct, checked: true, sessionDay: '2026-11-13', at: new Date('2026-11-13T09:00:00Z') })
  await evidence(mastered.id, true)
  await evidence(learning.nodeId, false)

  const stored = picks({ learning: learning.nodeId, mastered: mastered.id, next: next.nodeId, a2: a2.nodeId })
  const read: string[] = []
  const api = watchApi(ctx, async (id) => {
    read.push(id)
    return stored
  })
  return { ctx, api, goalId, read, nodes: { learning, mastered, next, a2 }, setNow: (d: Date) => void (now = d) }
}

const videos = (items: WatchItemDTO[]) => items.map((i) => i.clip.videoId)

describe('getWatchFeed', { timeout: 30_000 }, () => {
  it('reads the active plan and orders learning, then mastered, then next; best rank first within a topic', async () => {
    const { api, goalId, read, nodes } = await setup((n) => [
      { nodeId: n.next, rank: 0, clip: clip('next0') },
      { nodeId: n.mastered, rank: 0, clip: clip('mast0') },
      { nodeId: n.learning, rank: 1, clip: clip('lear1') },
      { nodeId: n.learning, rank: 0, clip: clip('lear0') },
    ])
    const feed = await api.getWatchFeed({})
    expect(read).toEqual([goalId])
    expect(videos(feed.items)).toEqual(['lear0', 'lear1', 'mast0', 'next0'])
    expect(feed.items[0]).toEqual({ clip: clip('lear0'), nodeId: nodes.learning.nodeId, nodeTitle: nodes.learning.title, level: 'A1' })
    expect(feed.next).toBeNull()
  })

  it('filters by level and by topic', async () => {
    const { api, nodes } = await setup((n) => [
      { nodeId: n.learning, rank: 0, clip: clip('lear0') },
      { nodeId: n.a2, rank: 0, clip: clip('a2x0') },
      { nodeId: n.next, rank: 0, clip: clip('next0') },
    ])
    expect(videos((await api.getWatchFeed({ level: 'A2' })).items)).toEqual(['a2x0'])
    expect(videos((await api.getWatchFeed({ level: 'A1' })).items)).toEqual(['lear0', 'next0'])
    expect(videos((await api.getWatchFeed({ nodeId: nodes.next.nodeId })).items)).toEqual(['next0'])
  })

  it('pages by cursor without repeating a clip', async () => {
    const { api } = await setup((n) => ['a', 'b', 'c', 'd', 'e'].map((v, rank) => ({ nodeId: n.learning, rank, clip: clip(v) })))
    const seen: string[] = []
    let cursor: string | undefined
    let pages = 0
    do {
      const page = await api.getWatchFeed({ limit: 2, cursor })
      seen.push(...videos(page.items))
      cursor = page.next ?? undefined
      pages++
    } while (cursor)
    expect(pages).toBe(3)
    expect(seen).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('leaves out clips of topics past the plan’s target level', async () => {
    const { api } = await setup((n) => [
      { nodeId: n.learning, rank: 0, clip: clip('lear0') },
      { nodeId: 'tr.c1.vocab.gone', rank: 0, clip: clip('gone0') },
    ])
    expect(videos((await api.getWatchFeed({})).items)).toEqual(['lear0'])
  })
})

describe('getPhraseOfTheDay', { timeout: 30_000 }, () => {
  it('keeps one pick all day and moves to another the next day', async () => {
    const { api, setNow } = await setup((n) => [
      { nodeId: n.learning, rank: 0, clip: clip('lear0') },
      { nodeId: n.mastered, rank: 0, clip: clip('mast0') },
      { nodeId: n.next, rank: 0, clip: clip('next0') },
    ])
    const morning = await api.getPhraseOfTheDay()
    // 23:30 in Istanbul is still the same day there.
    setNow(new Date('2026-11-14T20:30:00Z'))
    const night = await api.getPhraseOfTheDay()
    setNow(new Date('2026-11-15T08:00:00Z'))
    const tomorrow = await api.getPhraseOfTheDay()

    expect(morning).not.toBeNull()
    expect(night).toEqual(morning)
    expect(tomorrow).not.toBeNull()
    expect(tomorrow?.clip.videoId).not.toBe(morning?.clip.videoId)
    // Only topics already met are picked, never one still ahead.
    expect(['lear0', 'mast0']).toContain(morning?.clip.videoId)
    expect(['lear0', 'mast0']).toContain(tomorrow?.clip.videoId)
  })

  it('is null when no learning or mastered topic has a clip', async () => {
    const { api } = await setup((n) => [{ nodeId: n.next, rank: 0, clip: clip('next0') }])
    expect(await api.getPhraseOfTheDay()).toBeNull()
  })

  it('with a planId reads that plan while another is active; another id is not_found', async () => {
    const { ctx, api, goalId, read } = await setup((n) => [{ nodeId: n.learning, rank: 0, clip: clip('lear0') }])
    const { plan: other } = await plansApi(ctx).createPlan({
      language: 'tr', explanationLocale: 'en', nativeLanguage: 'ar', targetLevel: 'A2', minutesPerDay: 20, start: { mode: 'new' },
    })
    expect((await getFirstUser(ctx.db))?.activeGoalId).toBe(goalId)
    read.length = 0
    expect((await api.getPhraseOfTheDay({ planId: other.id }))?.clip.videoId).toBe('lear0')
    expect(read).toEqual([other.id])
    await expect(api.getPhraseOfTheDay({ planId: randomUUID() })).rejects.toMatchObject({ code: 'not_found' })
    // Another learner's plan is not this learner's to read.
    const me = await getFirstUser(ctx.db)
    const mine = me && (await getActiveGoal(ctx.db, me.id))
    if (!mine) throw new Error('no plan')
    const stranger = await createUser(ctx.db, { displayName: 'Other', uiLocale: 'en', explanationLocale: 'en', timeZone: 'UTC' })
    const theirs = await createGoal(ctx.db, { userId: stranger.id, graphId: mine.graphId, targetLevel: 'A2' })
    await expect(api.getPhraseOfTheDay({ planId: theirs.id })).rejects.toMatchObject({ code: 'not_found' })
  })
})
