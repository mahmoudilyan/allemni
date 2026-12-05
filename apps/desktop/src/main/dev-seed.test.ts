import { type Db, getDocs, listDue, listMistakes, openDb, recentSummaries } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { demoSeedEnabled, seedDemo } from './dev-seed'
import { createApi, createContext } from './services'

const NOW = new Date('2026-11-12T09:00:00Z')
const TABLES = ['users', 'goals', 'cards', 'reviews', 'evidence', 'mistakes', 'talk_turns', 'session_summaries', 'weekly_reviews', 'learner_notes', 'library_sources', 'library_chunks', 'memory_docs']

async function setup() {
  const db = await openDb({})
  const ctx = await createContext({ db, clock: () => NOW })
  return { db, ctx, api: createApi(ctx) }
}

async function rowCounts(db: Db): Promise<Record<string, number>> {
  const counts: Record<string, number> = {}
  for (const table of TABLES) {
    const { rows } = await db.$client.query<{ n: number }>(`select count(*)::int as n from ${table}`)
    counts[table] = rows[0]?.n ?? 0
  }
  return counts
}

describe('seedDemo', () => {
  it('creates a mid-A1 learner with mastered topics, due cards, a mistake, a talk and a weekly review', async () => {
    const { db, ctx, api } = await setup()
    expect(await seedDemo(ctx)).toEqual({ seeded: true })

    const state = await api.getAppState()
    expect(state.user).toMatchObject({ displayName: 'Mahmoud', uiLocale: 'en', explanationLocale: 'ar' })
    expect(state.goal).toMatchObject({ targetLevel: 'A2', minutesPerDay: 20 })

    const statuses = (await api.getRoadmap()).levels.flatMap((l) => l.nodes.map((n) => n.status))
    expect(statuses.filter((s) => s === 'mastered')).toHaveLength(18)
    expect(statuses.filter((s) => s === 'learning')).toHaveLength(2)

    const userId = state.user?.id ?? ''
    expect(await listDue(db, userId, NOW, 100)).toHaveLength(22)
    expect(await listMistakes(db, userId, { since: new Date(0), limit: 10 })).toHaveLength(1)
    expect((await recentSummaries(db, userId, 10)).map((s) => s.kind)).toContain('talk')
    expect((await api.getWeeklyReview()).summary).not.toBeNull()
  })

  it('spreads mastery evidence over the last 12 days', async () => {
    const { db, ctx } = await setup()
    await seedDemo(ctx)
    const { rows: [span] } = await db.$client.query<{ oldest: Date; newest: Date }>('select min(at) as oldest, max(at) as newest from evidence')
    const days = (at: Date | undefined) => (NOW.getTime() - new Date(at ?? 0).getTime()) / 86_400_000
    expect(days(span?.oldest)).toBeLessThanOrEqual(12)
    expect(days(span?.oldest)).toBeGreaterThan(10)
    expect(days(span?.newest)).toBeGreaterThanOrEqual(0)
  })

  it('fills the Library: a file, a YouTube channel with clips, Tatoeba sentences and a Recent document', async () => {
    const { db, ctx, api } = await setup()
    await seedDemo(ctx)

    const sources = await api.listSources()
    expect(sources.map((s) => [s.kind, s.status])).toEqual(
      expect.arrayContaining([['file', 'ready'], ['youtube', 'ready'], ['tatoeba', 'ready']]),
    )
    expect(sources.every((s) => s.items > 0)).toBe(true)
    expect(sources.find((s) => s.kind === 'youtube')?.note).toEqual({ listed: 15, withCaptions: 12 })
    expect(sources.find((s) => s.kind === 'tatoeba')?.license).toBe('CC BY 2.0 FR')

    expect((await api.searchLibrary({ query: 'ev', limit: 10 })).hits.length).toBeGreaterThan(0)
    expect(await api.findClips({ phrase: 'evde', limit: 3 })).not.toHaveLength(0)
    expect(await api.findSentences({ phrase: 'kimse', limit: 5 })).not.toHaveLength(0)

    const { activePlanId, user } = await api.getAppState()
    const docs = await getDocs(db, user?.id ?? '', [activePlanId ?? ''])
    expect(docs.find((d) => d.kind === 'recent')?.body).toBeTruthy()
  })

  it('a second run changes nothing', async () => {
    const { db, ctx } = await setup()
    await seedDemo(ctx)
    const before = await rowCounts(db)
    expect(await seedDemo(ctx)).toEqual({ seeded: false })
    expect(await rowCounts(db)).toEqual(before)
  })

  it('leaves a data dir that already has a learner alone', async () => {
    const { db, ctx, api } = await setup()
    await api.completeOnboarding({ displayName: 'Ayşe', locale: 'en', timeZone: 'UTC', targetLevel: 'A2', deadline: null, minutesPerDay: 20 })
    const before = await rowCounts(db)
    expect(await seedDemo(ctx)).toEqual({ seeded: false })
    expect(await rowCounts(db)).toEqual(before)
  })
})

describe('demoSeedEnabled', () => {
  it('only a dev build with ALLEMNI_DEMO_SEED=1 seeds', () => {
    expect(demoSeedEnabled(false, { ALLEMNI_DEMO_SEED: '1' })).toBe(true)
    expect(demoSeedEnabled(true, { ALLEMNI_DEMO_SEED: '1' })).toBe(false)
    expect(demoSeedEnabled(false, { ALLEMNI_DEMO_SEED: 'true' })).toBe(false)
    expect(demoSeedEnabled(false, {})).toBe(false)
  })
})
