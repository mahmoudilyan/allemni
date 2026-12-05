import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type AppEvent, type CreatePlanInput, type OnboardingInput, type SetupStepDTO, type SuggestedChannel } from '@allemni/contract'
import { createGoal, createUser, type Db, getActiveGoal, getFirstUser, getPlanSetup, listSources, openDb, savePlanSetup } from '@allemni/db'
import { describe, expect, it, vi } from 'vitest'
import { fixtureFetch } from '../library/free/download'
import { FAKE_YT_DLP } from '../library/youtube'
import { createContext } from './context'
import { createServices } from './index'
import type { MatchJourney } from './setup'

const NOW = new Date('2026-11-14T09:00:00Z')
const FIXTURES = join(import.meta.dirname, '../../../e2e/fixtures/library')
const FAKE = join(import.meta.dirname, '../../..', FAKE_YT_DLP)

const onboarding: OnboardingInput = { displayName: 'Mahmoud', locale: 'en', timeZone: 'Europe/Istanbul', targetLevel: 'A2', deadline: null, minutesPerDay: 20 }
const channel = (id: string, level: SuggestedChannel['level']): SuggestedChannel => ({
  id, title: `Kanal ${id}`, url: `https://www.youtube.com/@${id}/videos`, level, why: { en: 'Slow.', ar: 'بطيء.' },
})
/** The B1 channel is above an A2 plan, so it is never added. */
const CHANNELS = [channel('kanal', 'A1'), channel('ikinci', 'A2'), channel('ucuncu', 'B1')]
const ALL_ON = { native: true, clips: true }
const plan = (materials = ALL_ON): CreatePlanInput => ({
  language: 'tr', nativeLanguage: 'ar', explanationLocale: 'ar', targetLevel: 'A2', minutesPerDay: 20, start: { mode: 'new' }, materials,
})

const statuses = (steps: SetupStepDTO[]) => Object.fromEntries(steps.map((s) => [s.id, s.status]))

/**
 * A learner with no plan yet. yt-dlp is the fake one or missing; a missing one can't be downloaded,
 * since setup's fetch is offline. `db` relaunches on an existing database.
 */
async function setup(o: { ytDlp?: 'fake' | 'missing'; channels?: SuggestedChannel[]; db?: Db; onboard?: boolean } = {}) {
  const db = o.db ?? (await openDb({}))
  const events: AppEvent[] = []
  const ctx = await createContext({ db, clock: () => NOW, emit: (e) => events.push(e) })
  const workDir = await mkdtemp(join(tmpdir(), 'allemni-setup-'))
  let ytDlp = o.ytDlp === 'missing' ? null : FAKE
  const offline = vi.fn(async (): Promise<Response> => Promise.reject(new TypeError('offline')))
  const matched: { goalId: string; youtubeReady: number }[] = []
  const matchJourney: MatchJourney = async (goalId, report) => {
    const user = await getFirstUser(db)
    const sources = await listSources(db, user?.id ?? '', { goalId, language: 'tr' })
    matched.push({ goalId, youtubeReady: sources.filter((s) => s.kind === 'youtube' && s.status === 'ready').length })
    report(1, 2)
    return { nodes: 2, clips: 3, sentences: 4 }
  }
  const services = createServices(ctx, {
    materials: { fetch: fixtureFetch(FIXTURES), workDir },
    youtube: { ytDlp: () => ytDlp, tmpDir: workDir, channels: o.channels ?? CHANNELS },
    setup: { binDir: join(workDir, 'bin'), fetch: offline, matchJourney, pollMs: 10 },
  })
  const { api, planSetup } = services
  if (o.onboard !== false) await api.completeOnboarding(onboarding)
  const userId = async () => (await getFirstUser(db))?.id ?? ''
  const sources = async (kind: string) => (await listSources(db, await userId(), { goalId: null, language: 'tr' })).filter((s) => s.kind === kind)
  /** Creates a plan, opens it (a new plan no longer takes over) and waits for its setup to finish. */
  async function create(materials = ALL_ON) {
    const { plan: created } = await api.createPlan(plan(materials))
    await api.setActivePlan({ id: created.id })
    await planSetup.run(created.id)
    return created.id
  }
  const install = () => void (ytDlp = FAKE)
  return { db, api, planSetup, events, matched, sources, create, install, offline, userId }
}

describe('plan setup', { timeout: 60_000 }, () => {
  it('runs yt-dlp, channels, Tatoeba and matching in order, emitting each change', async () => {
    const { api, create, events, matched, sources } = await setup()
    const goalId = await create()

    const setupEvents = events.flatMap((e) => (e.type === 'plan.setup' && e.goalId === goalId ? [e.steps] : []))
    const started = [...new Set(setupEvents.flatMap((steps) => steps.filter((s) => s.status === 'running').map((s) => s.id)))]
    expect(started).toEqual(['ytdlp', 'channels', 'tatoeba', 'match'])
    expect(await api.getPlanSetup()).toEqual({
      planId: goalId,
      steps: [
        { id: 'ytdlp', status: 'done' },
        { id: 'channels', status: 'done', done: 2, total: 2 },
        { id: 'tatoeba', status: 'done' },
        { id: 'match', status: 'done', done: 2, total: 2 },
      ],
    })
    // The channels at or below the plan's level, shared by every plan of the language, indexed before matching.
    expect((await sources('youtube')).map((s) => [s.uri, s.status]).sort()).toEqual([
      ['https://www.youtube.com/@ikinci/videos', 'ready'],
      ['https://www.youtube.com/@kanal/videos', 'ready'],
    ])
    expect((await sources('tatoeba')).map((s) => s.status)).toEqual(['ready'])
    expect(matched).toEqual([{ goalId, youtubeReady: 2 }])
  })

  it("a yt-dlp that can't be downloaded fails the clips but not the sentences or the matching (Review Focus 2)", async () => {
    const { api, create, offline, sources, matched } = await setup({ ytDlp: 'missing' })
    const goalId = await create()
    expect(offline).toHaveBeenCalledWith('https://github.com/yt-dlp/yt-dlp/releases/download/2026.10.26/yt-dlp_macos', expect.anything())
    const steps = (await api.getPlanSetup())?.steps ?? []
    expect(steps.slice(0, 2)).toEqual([
      { id: 'ytdlp', status: 'failed', error: 'network' },
      { id: 'channels', status: 'failed', error: 'yt_dlp_missing' },
    ])
    expect(statuses(steps)).toMatchObject({ tatoeba: 'done', match: 'done' })
    expect(await sources('youtube')).toEqual([])
    expect(matched.map((m) => m.goalId)).toEqual([goalId])
  })

  it('Try again runs the failed steps, then matches again', async () => {
    const { api, planSetup, create, install, matched } = await setup({ ytDlp: 'missing' })
    const goalId = await create()
    install()
    const retried = await api.retryPlanSetup()
    expect(retried && statuses(retried.steps)).toEqual({ ytdlp: 'pending', channels: 'pending', tatoeba: 'done', match: 'pending' })
    await planSetup.run(goalId)
    expect(statuses((await api.getPlanSetup())?.steps ?? [])).toEqual({ ytdlp: 'done', channels: 'done', tatoeba: 'done', match: 'done' })
    expect(matched.map((m) => m.youtubeReady)).toEqual([0, 2])
  })

  it('a second plan for the same language adds no channels and does not reinstall Tatoeba (Review Focus 3)', async () => {
    const { api, create, sources, matched } = await setup()
    await create()
    const before = { youtube: (await sources('youtube')).map((s) => s.id).sort(), tatoeba: (await sources('tatoeba')).map((s) => s.id) }

    const second = await create()
    expect((await sources('youtube')).map((s) => s.id).sort()).toEqual(before.youtube)
    expect((await sources('tatoeba')).map((s) => s.id)).toEqual(before.tatoeba)
    expect(statuses((await api.getPlanSetup())?.steps ?? [])).toEqual({ ytdlp: 'done', channels: 'done', tatoeba: 'done', match: 'done' })
    expect(matched.at(-1)).toEqual({ goalId: second, youtubeReady: 2 })
  })

  it('clips and native audio left off are skipped, and only the matching runs', async () => {
    const { api, create, sources } = await setup()
    await create({ native: false, clips: false })
    expect((await api.getPlanSetup())?.steps).toEqual([
      { id: 'ytdlp', status: 'skipped', error: 'off' },
      { id: 'channels', status: 'skipped', error: 'off' },
      { id: 'tatoeba', status: 'skipped', error: 'off' },
      { id: 'match', status: 'done', done: 2, total: 2 },
    ])
    expect(await sources('youtube')).toEqual([])
    expect(await sources('tatoeba')).toEqual([])
  })

  it('a language without suggested channels skips them with a reason', async () => {
    const { api, create } = await setup({ channels: [] })
    await create({ native: false, clips: true })
    expect((await api.getPlanSetup())?.steps[1]).toEqual({ id: 'channels', status: 'skipped', error: 'no_channels_for_language' })
  })

  it('quitting mid-setup resumes from the running step on the next launch (Review Focus 4)', async () => {
    const first = await setup()
    const { plan: created } = await first.api.createPlan(plan({ native: false, clips: true }))
    // What the database holds when the app quit while indexing channels: the import never finished.
    await first.planSetup.run(created.id)
    await savePlanSetup(first.db, created.id, [
      { id: 'ytdlp', status: 'done' },
      { id: 'channels', status: 'running', done: 0, total: 2 },
      { id: 'tatoeba', status: 'skipped', error: 'off' },
      { id: 'match', status: 'pending' },
    ], NOW)
    for (const s of await first.sources('youtube')) await first.db.$client.query(`update library_sources set status = 'indexing' where id = $1`, [s.id])

    const relaunched = await setup({ db: first.db, onboard: false })
    await relaunched.planSetup.resume()
    expect(statuses((await relaunched.api.getPlanSetup({ planId: created.id }))?.steps ?? [])).toEqual({ ytdlp: 'done', channels: 'done', tatoeba: 'skipped', match: 'done' })
    expect((await relaunched.sources('youtube')).map((s) => s.status)).toEqual(['ready', 'ready'])
    expect(relaunched.matched.map((m) => m.goalId)).toContain(created.id)
  })

  it('a plan from before plan setup existed gets one, with clips and sentences on, on the first launch', async () => {
    const { db, planSetup, api, matched } = await setup()
    // Onboarding made a plan the way Plan 9 did, with no setup.
    const goalId = (await getFirstUser(db))?.activeGoalId ?? ''
    expect(await getPlanSetup(db, goalId)).toBeNull()

    await planSetup.resume()
    expect(statuses((await api.getPlanSetup())?.steps ?? [])).toEqual({ ytdlp: 'done', channels: 'done', tatoeba: 'done', match: 'done' })
    expect(matched.map((m) => m.goalId)).toEqual([goalId])
  })

  it('getPlanSetup is null while the active plan has none', async () => {
    const { api } = await setup()
    expect(await api.getPlanSetup()).toBeNull()
  })

  it('getPlanSetup and retryPlanSetup with a planId read that plan while another is active; another id is not_found', async () => {
    const { db, api, planSetup, install } = await setup({ ytDlp: 'missing' })
    const active = (await api.getAppState()).activePlanId ?? ''
    const { plan: other } = await api.createPlan(plan())
    await planSetup.run(other.id)
    expect((await api.getAppState()).activePlanId).toBe(active)
    expect(await api.getPlanSetup()).toBeNull()
    expect(await api.getPlanSetup({ planId: other.id })).toMatchObject({ planId: other.id, steps: [{ id: 'ytdlp', status: 'failed' }, {}, {}, {}] })
    install()
    const retried = await api.retryPlanSetup({ planId: other.id })
    expect(retried && { planId: retried.planId, ytdlp: retried.steps[0]?.status }).toEqual({ planId: other.id, ytdlp: 'pending' })
    await planSetup.run(other.id)
    expect((await api.getPlanSetup({ planId: other.id }))?.steps[0]).toEqual({ id: 'ytdlp', status: 'done' })
    const unknown = '00000000-0000-4000-8000-000000000000'
    await expect(api.getPlanSetup({ planId: unknown })).rejects.toMatchObject({ code: 'not_found' })
    await expect(api.retryPlanSetup({ planId: unknown })).rejects.toMatchObject({ code: 'not_found' })
    // Another learner's plan, with a setup of its own, is refused the same way.
    const me = await getFirstUser(db)
    const mine = me && (await getActiveGoal(db, me.id))
    if (!mine) throw new Error('no plan')
    const stranger = await createUser(db, { displayName: 'Other', uiLocale: 'en', explanationLocale: 'en', timeZone: 'UTC' })
    const theirs = await createGoal(db, { userId: stranger.id, graphId: mine.graphId, targetLevel: 'A2' })
    await savePlanSetup(db, theirs.id, [], new Date())
    await expect(api.getPlanSetup({ planId: theirs.id })).rejects.toMatchObject({ code: 'not_found' })
    await expect(api.retryPlanSetup({ planId: theirs.id })).rejects.toMatchObject({ code: 'not_found' })
  })
})
