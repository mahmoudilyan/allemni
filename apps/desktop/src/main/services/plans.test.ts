import { randomUUID } from 'node:crypto'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ApiError, type CreatePlanInput, type OnboardingInput } from '@allemni/contract'
import { type Graph, localDayKey } from '@allemni/core'
import { addSummary, createSource, getDocs, getFirstUser, listAssumed, listDue, listEvidence, listSources, nodeIdsWithCards, openDb, recentSummaries, recordEvidence } from '@allemni/db'
import { describe, expect, it, vi } from 'vitest'
import { fixtureFetch } from '../library/free/download'
import { FAKE_YT_DLP } from '../library/youtube'
import { dispatch } from '../phone/dispatch'
import { createContext, type ServiceContext } from './context'
import { createApi } from './index'

const NOW = new Date('2026-11-12T09:00:00Z')
const DAY_MS = 86_400_000

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'ar',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: null,
  minutesPerDay: 20,
}

const plan = (start: CreatePlanInput['start'], over: Partial<CreatePlanInput> = {}): CreatePlanInput => ({
  language: 'tr', explanationLocale: 'ar', nativeLanguage: 'ar', targetLevel: 'A2', minutesPerDay: 30, start, ...over,
})

async function setup(): Promise<{ ctx: ServiceContext; api: ReturnType<typeof createApi>; userId: string; graph: Graph }> {
  const ctx = await createContext({ db: await openDb({}), clock: () => NOW })
  const api = createApi(ctx)
  await api.completeOnboarding(onboarding)
  const user = await getFirstUser(ctx.db)
  if (!user) throw new Error('no user')
  return { ctx, api, userId: user.id, graph: (await ctx.graph()).graph }
}

const idsAt = (graph: Graph, level: string) => graph.nodes.filter((n) => n.level === level).map((n) => n.id)

async function rejection(p: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await p.then(() => null, (e: unknown) => e)
  if (!(error instanceof ApiError)) throw new Error(`expected ApiError, got ${String(error)}`)
  return error
}

/** Checked evidence on `days` separate days: right answers master a memory node, one wrong answer only starts it. */
async function evidence(ctx: ServiceContext, userId: string, nodeId: string, correct: boolean, days: number): Promise<void> {
  for (let d = 0; d < days; d++) {
    const at = new Date(NOW.getTime() - (d + 1) * DAY_MS)
    await recordEvidence(ctx.db, {
      id: randomUUID(), userId, nodeId, source: 'review', correct, checked: true, sessionDay: localDayKey(at, 'Europe/Istanbul'), at,
    })
  }
}

describe('learning plans', { timeout: 30_000 }, () => {
  it('onboarding creates the first plan, active, started as new', async () => {
    const { api } = await setup()
    const state = await api.getAppState()
    expect(state.plans).toHaveLength(1)
    expect(state.activePlanId).toBe(state.plans[0]?.id)
    expect(state.plans[0]).toMatchObject({
      subject: 'turkish', language: 'tr', targetLevel: 'A2', minutesPerDay: 20, explanationLocale: 'ar',
      startMode: 'new', startLevel: null, active: true, progress: { mastered: 0, currentLevel: 'A1' },
      nativeLanguage: null, purpose: null, interests: [], targetDate: null,
    })
    expect(state.plans[0]?.progress.total).toBeGreaterThan(0)
    expect(await api.listPlans()).toEqual(state.plans)
  })

  it('before onboarding there are no plans', async () => {
    const api = createApi(await createContext({ db: await openDb({}), clock: () => NOW }))
    expect(await api.getAppState()).toMatchObject({ plans: [], activePlanId: null })
  })

  it('lists languages with only Turkish available', async () => {
    const { api } = await setup()
    const languages = await api.listLanguages()
    expect(languages[0]).toEqual({ language: 'tr', available: true, offline: true })
    expect(languages.filter((l) => l.available)).toHaveLength(1)
    expect(languages.map((l) => l.language)).toEqual(expect.arrayContaining(['de', 'es', 'fr']))
  })

  it('known A1: every A1 node assumed with cards due within 21 days, A2 untouched; the plan in progress stays active', async () => {
    const { ctx, api, userId, graph } = await setup()
    const first = (await api.getAppState()).activePlanId
    const { plan: created, next } = await api.createPlan(plan({ mode: 'known', level: 'A1' }))
    expect(next).toBe('today')
    expect(created).toMatchObject({ startMode: 'known', startLevel: 'A1', targetLevel: 'A2', minutesPerDay: 30, active: false })

    const a1 = idsAt(graph, 'A1')
    expect([...(await listAssumed(ctx.db, userId))].sort()).toEqual([...a1].sort())
    const carded = await nodeIdsWithCards(ctx.db, userId)
    for (const id of idsAt(graph, 'A2')) expect(carded.has(id)).toBe(false)
    const facedA1 = graph.nodes.filter((n) => n.level === 'A1' && n.items.length + n.examples.length > 0).map((n) => n.id)
    expect(facedA1.length).toBeGreaterThan(0)
    for (const id of facedA1) expect(carded.has(id)).toBe(true)
    const dueIn21 = await listDue(ctx.db, userId, new Date(NOW.getTime() + 21 * DAY_MS), 10_000)
    expect(new Set(dueIn21.map((c) => c.nodeId))).toEqual(new Set(facedA1))

    const state = await api.getAppState()
    expect(state.activePlanId).toBe(first)
    // A new plan goes last in the learner's order.
    expect(state.plans.map((p) => [p.id, p.active])).toEqual([[first, true], [created.id, false]])
  })

  it('a second plan for the same language keeps existing evidence and mastery', async () => {
    const { ctx, api, userId, graph } = await setup()
    const [mastered = '', started = ''] = graph.nodes.filter((n) => n.level === 'A1' && n.knowledgeType === 'memory').map((n) => n.id)
    await evidence(ctx, userId, mastered, true, 3)
    await evidence(ctx, userId, started, false, 1)
    const before = await listEvidence(ctx.db, userId)
    const masteredBefore = (await api.getAppState()).plans[0]?.progress.mastered

    await api.createPlan(plan({ mode: 'known', level: 'A1' }))

    expect(await listEvidence(ctx.db, userId)).toEqual(before)
    const assumed = await listAssumed(ctx.db, userId)
    expect(assumed.has(mastered)).toBe(false)
    expect(assumed.has(started)).toBe(false)
    expect(assumed.size).toBe(idsAt(graph, 'A1').length - 2)
    const roadmap = await api.getRoadmap()
    const status = new Map(roadmap.levels.flatMap((l) => l.nodes).map((n) => [n.nodeId, n.status]))
    expect(status.get(mastered)).toBe('mastered')
    expect((await api.getAppState()).plans.find((p) => p.active)?.progress.mastered).toBe(masteredBefore)
    expect(masteredBefore).toBe(1)
  })

  it('re-picking a level the learner already placed into adds nothing new', async () => {
    const { ctx, api, userId } = await setup()
    await api.createPlan(plan({ mode: 'known', level: 'A1' }))
    const assumed = await listAssumed(ctx.db, userId)
    const due = (await listDue(ctx.db, userId, new Date(NOW.getTime() + 60 * DAY_MS), 10_000)).length
    await api.createPlan(plan({ mode: 'known', level: 'A1' }))
    expect(await listAssumed(ctx.db, userId)).toEqual(assumed)
    expect(await listDue(ctx.db, userId, new Date(NOW.getTime() + 60 * DAY_MS), 10_000)).toHaveLength(due)
  })

  it('test start sends the learner to placement, which runs against the new plan', async () => {
    const { ctx, api, userId } = await setup()
    const { plan: created, next } = await api.createPlan(plan({ mode: 'test' }, { targetLevel: 'A1' }))
    expect(next).toBe('placement')
    expect(created).toMatchObject({ startMode: 'test', startLevel: null })
    expect(await listAssumed(ctx.db, userId)).toEqual(new Set())
    expect(await api.startPlacement()).toMatchObject({ kind: 'level', level: 'A1', levelCount: 1 })
  })

  it('new start assumes nothing', async () => {
    const { ctx, api, userId } = await setup()
    const { plan: created, next } = await api.createPlan(plan({ mode: 'new' }))
    expect(next).toBe('today')
    expect(created.startMode).toBe('new')
    expect(await listAssumed(ctx.db, userId)).toEqual(new Set())
    expect(await nodeIdsWithCards(ctx.db, userId)).toEqual(new Set())
  })

  it('explanations follow the locale picked for the new plan', async () => {
    const { api } = await setup()
    const { plan: created } = await api.createPlan(plan({ mode: 'new' }, { explanationLocale: 'en' }))
    expect(created.explanationLocale).toBe('en')
    expect((await api.getAppState()).user).toMatchObject({ uiLocale: 'ar', explanationLocale: 'en' })
  })

  it.each([
    ['an unavailable language', plan({ mode: 'new' }, { language: 'de' })],
    ['an unknown target level', plan({ mode: 'new' }, { targetLevel: 'Z9' })],
    ['a known level above the target', plan({ mode: 'known', level: 'B1' })],
  ])('refuses %s with invalid_input and creates nothing', async (_, input) => {
    const { api } = await setup()
    expect((await rejection(api.createPlan(input))).code).toBe('invalid_input')
    expect(await api.listPlans()).toHaveLength(1)
  })

  it('createPlan before onboarding is no_user', async () => {
    const api = createApi(await createContext({ db: await openDb({}), clock: () => NOW }))
    expect((await rejection(api.createPlan(plan({ mode: 'new' })))).code).toBe('no_user')
  })

  it("createPlan stores the learner's details, and listPlans returns them", async () => {
    const { api } = await setup()
    const details = { name: 'Trip to Izmir', nativeLanguage: 'fa', purpose: 'travel', interests: ['food', 'music'], targetDate: '2027-05-31' } satisfies Partial<CreatePlanInput>
    const { plan: created } = await api.createPlan(plan({ mode: 'new' }, details))
    expect(created).toMatchObject({ ...details, customName: 'Trip to Izmir', interests: ['food', 'music'] })
    expect((await api.listPlans()).find((p) => p.id === created.id)).toEqual(created)
    // The target date is the plan's deadline, the end of that day where the learner lives.
    await api.setActivePlan({ id: created.id })
    expect(await api.getAppState()).toMatchObject({ goal: { deadline: '2027-05-31' } })
  })

  it('createPlan refuses a native language that is the language to learn', async () => {
    const { api } = await setup()
    expect((await rejection(api.createPlan(plan({ mode: 'new' }, { nativeLanguage: 'tr' })))).code).toBe('invalid_input')
  })

  it('createPlan without a Guru gives the plan Ahmet; with one that speaks its language, that one', async () => {
    const { api } = await setup()
    const { plan: made } = await api.createPlan(plan({ mode: 'new' }))
    expect(made.guru).toMatchObject({ name: 'Ahmet', face: 'A' })
    const mine = await api.createGuru({
      name: 'Nermin', face: 'N', color: 'b', role: 'Neighbour', personality: '', speaks: ['tr'], explainsIn: [], correction: 'gentle',
      skills: [{ id: 'cefr-method', kind: 'method' }], voice: null,
    })
    const { plan: withNermin } = await api.createPlan(plan({ mode: 'new' }, { guruId: mine.id }))
    expect(withNermin.guru).toMatchObject({ id: mine.id, name: 'Nermin' })
  })

  it('createPlan refuses an unknown Guru, or one that does not speak the language', async () => {
    const { api } = await setup()
    const before = (await api.listPlans()).length
    expect(await rejection(api.createPlan(plan({ mode: 'new' }, { guruId: randomUUID() })))).toMatchObject({ code: 'not_found' })
    const deniz = (await api.listGurus()).find((g) => g.name === 'Deniz')
    expect(await rejection(api.createPlan(plan({ mode: 'new' }, { guruId: deniz?.id })))).toMatchObject({ code: 'invalid_input', message: 'cannot_teach' })
    expect(await api.listPlans()).toHaveLength(before)
  })

  it("updatePlan changes the learner's details; null clears the purpose and target date", async () => {
    const { api } = await setup()
    const id = (await api.getAppState()).activePlanId ?? ''
    const [edited] = await api.updatePlan({ id, nativeLanguage: 'en', purpose: 'work', interests: ['tech'], targetDate: '2027-09-01' })
    expect(edited).toMatchObject({ nativeLanguage: 'en', purpose: 'work', interests: ['tech'], targetDate: '2027-09-01' })
    const [cleared] = await api.updatePlan({ id, purpose: null, targetDate: null, interests: [] })
    expect(cleared).toMatchObject({ nativeLanguage: 'en', purpose: null, interests: [], targetDate: null })
    expect((await rejection(api.updatePlan({ id, nativeLanguage: 'tr' }))).code).toBe('invalid_input')
  })

  it('setActivePlan switches what startSession, getRoadmap and the app state use', async () => {
    const { api } = await setup()
    const first = (await api.getAppState()).activePlanId ?? ''
    const { plan: second } = await api.createPlan(plan({ mode: 'new' }, { targetLevel: 'A1', minutesPerDay: 45 }))
    await api.setActivePlan({ id: second.id })
    expect((await api.startSession()).goalMinutes).toBe(45)
    expect((await api.getRoadmap()).targetLevel).toBe('A1')

    const plans = await api.setActivePlan({ id: first })
    expect(plans.find((p) => p.active)?.id).toBe(first)
    expect((await api.startSession()).goalMinutes).toBe(20)
    expect((await api.getRoadmap()).targetLevel).toBe('A2')
    expect(await api.getAppState()).toMatchObject({ activePlanId: first, goal: { targetLevel: 'A2', minutesPerDay: 20 } })
    expect(plans.find((p) => p.id === second.id)?.active).toBe(false)
  })

  it('setActivePlan on an unknown plan is not_found', async () => {
    const { api } = await setup()
    expect((await rejection(api.setActivePlan({ id: randomUUID() }))).code).toBe('not_found')
  })

  it('archiving the active plan hands active to the newest remaining plan; an archived plan cannot be picked', async () => {
    const { api } = await setup()
    const first = (await api.getAppState()).activePlanId ?? ''
    const { plan: second } = await api.createPlan(plan({ mode: 'new' }))

    const plans = await api.archivePlan({ id: second.id })
    expect(plans.map((p) => [p.id, p.active])).toEqual([[first, true]])
    expect((await api.getAppState()).activePlanId).toBe(first)
    expect((await rejection(api.setActivePlan({ id: second.id }))).code).toBe('not_found')
    expect((await rejection(api.archivePlan({ id: second.id }))).code).toBe('not_found')

    expect(await api.archivePlan({ id: first })).toEqual([])
    expect(await api.getAppState()).toMatchObject({ plans: [], activePlanId: null, goal: null })
  })

  it('a plan is named by its language in the interface language until renamed; null resets it', async () => {
    const { api } = await setup()
    const id = (await api.getAppState()).activePlanId ?? ''
    expect((await api.listPlans())[0]).toMatchObject({ name: 'التركية', customName: null, archived: false })

    const renamed = await api.updatePlan({ id, name: 'Trip to Izmir' })
    expect(renamed[0]).toMatchObject({ name: 'Trip to Izmir', customName: 'Trip to Izmir' })
    expect((await api.listPlans())[0]?.name).toBe('Trip to Izmir')

    expect((await api.updatePlan({ id, name: null }))[0]).toMatchObject({ name: 'التركية', customName: null })
  })

  it('a name over 60 characters is invalid_input at the boundary', async () => {
    const { api } = await setup()
    const id = (await api.getAppState()).activePlanId ?? ''
    const result = await dispatch(api, 'updatePlan', { id, name: 'x'.repeat(61) })
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid_input' } })
    expect((await api.listPlans())[0]?.customName).toBeNull()
  })

  it('editing changes target, minutes and explanation language; lowering the target keeps mastered nodes mastered', async () => {
    const { ctx, api, userId, graph } = await setup()
    const id = (await api.getAppState()).activePlanId ?? ''
    const a2 = graph.nodes.find((n) => n.level === 'A2' && n.knowledgeType === 'memory')?.id ?? ''
    await evidence(ctx, userId, a2, true, 3)
    const before = await listEvidence(ctx.db, userId)
    const cards = await nodeIdsWithCards(ctx.db, userId)

    const [lowered] = await api.updatePlan({ id, targetLevel: 'A1', minutesPerDay: 45, explanationLocale: 'en' })
    expect(lowered).toMatchObject({ targetLevel: 'A1', minutesPerDay: 45, explanationLocale: 'en' })
    expect(await api.getAppState()).toMatchObject({ goal: { targetLevel: 'A1', minutesPerDay: 45 }, user: { explanationLocale: 'en' } })
    expect(await listEvidence(ctx.db, userId)).toEqual(before)
    expect(await nodeIdsWithCards(ctx.db, userId)).toEqual(cards)

    await api.updatePlan({ id, targetLevel: 'A2' })
    const status = new Map((await api.getRoadmap()).levels.flatMap((l) => l.nodes).map((n) => [n.nodeId, n.status]))
    expect(status.get(a2)).toBe('mastered')
  })

  it('updatePlan refuses an unknown level or plan', async () => {
    const { api } = await setup()
    const id = (await api.getAppState()).activePlanId ?? ''
    expect((await rejection(api.updatePlan({ id, targetLevel: 'Z9' }))).code).toBe('invalid_input')
    expect((await rejection(api.updatePlan({ id: randomUUID(), name: 'x' }))).code).toBe('not_found')
  })

  it('archived plans list on request; unarchiving brings one back to the sidebar', async () => {
    const { api } = await setup()
    const first = (await api.getAppState()).activePlanId ?? ''
    const { plan: second } = await api.createPlan(plan({ mode: 'new' }))
    await api.archivePlan({ id: first })

    expect((await api.listPlans()).map((p) => p.id)).toEqual([second.id])
    const all = await api.listPlans({ includeArchived: true })
    expect(all.map((p) => [p.id, p.archived])).toEqual([[second.id, false], [first, true]])

    const back = await api.unarchivePlan({ id: first })
    expect(back.map((p) => p.id)).toEqual([second.id, first])
    expect((await api.getAppState()).plans.map((p) => p.id)).toEqual([second.id, first])
    expect((await rejection(api.unarchivePlan({ id: first }))).code).toBe('not_found')
  })

  it('deleting the active plan of two hands active to the other and keeps cards and evidence', async () => {
    const { ctx, api, userId, graph } = await setup()
    const first = (await api.getAppState()).activePlanId ?? ''
    const { plan: second } = await api.createPlan(plan({ mode: 'known', level: 'A1' }))
    const node = graph.nodes.find((n) => n.level === 'A1' && n.knowledgeType === 'memory')?.id ?? ''
    await evidence(ctx, userId, node, true, 2)
    const evidenceBefore = await listEvidence(ctx.db, userId)
    const cardsBefore = await nodeIdsWithCards(ctx.db, userId)
    const assumedBefore = await listAssumed(ctx.db, userId)

    const plans = await api.deletePlan({ id: second.id })
    expect(plans.map((p) => [p.id, p.active])).toEqual([[first, true]])
    expect((await api.getAppState()).activePlanId).toBe(first)
    expect(await listEvidence(ctx.db, userId)).toEqual(evidenceBefore)
    expect(await nodeIdsWithCards(ctx.db, userId)).toEqual(cardsBefore)
    expect(await listAssumed(ctx.db, userId)).toEqual(assumedBefore)
    expect((await rejection(api.deletePlan({ id: second.id }))).code).toBe('not_found')
  })

  it('deleting the last plan leaves no active plan, the Create-your-first-plan state', async () => {
    const { api } = await setup()
    const id = (await api.getAppState()).activePlanId ?? ''
    expect(await api.deletePlan({ id })).toEqual([])
    expect(await api.getAppState()).toMatchObject({ plans: [], activePlanId: null, goal: null })
  })

  it("deleting removes the plan's summaries, memory and own sources, but not the shared Tatoeba", async () => {
    const { ctx, api, userId } = await setup()
    const first = (await api.getAppState()).activePlanId ?? ''
    const { plan: second } = await api.createPlan(plan({ mode: 'new' }))
    const summary = { practiced: [], mistakes: [], nextFocus: '' }
    await addSummary(ctx.db, { userId, goalId: second.id, kind: 'session', sessionDay: '2026-11-12', summary, now: NOW })
    await addSummary(ctx.db, { userId, goalId: first, kind: 'session', sessionDay: '2026-11-12', summary, now: NOW })
    await createSource(ctx.db, { userId, goalId: second.id, kind: 'web', title: 'mine', language: 'tr' })
    const tatoeba = await createSource(ctx.db, { userId, goalId: null, kind: 'tatoeba', title: 'Tatoeba', language: 'tr' })
    expect((await getDocs(ctx.db, userId, [second.id])).length).toBeGreaterThan(0)

    await api.deletePlan({ id: second.id })
    expect((await recentSummaries(ctx.db, userId, 10)).map((s) => s.goalId)).toEqual([first])
    expect(await getDocs(ctx.db, userId, [second.id])).toEqual([])
    expect((await listSources(ctx.db, userId, { goalId: second.id, language: 'tr' })).map((s) => s.id)).toEqual([tatoeba.id])
  })
})

describe('the New plan Materials step', { timeout: 30_000 }, () => {
  const FIXTURES = join(import.meta.dirname, '../../../e2e/fixtures/library')
  const CHANNELS = [{ id: 'kanal', title: 'Kanal', url: 'https://www.youtube.com/@kanal/videos', level: 'A1' as const, why: { en: 'Slow.', ar: 'بطيء.' } }]

  /** A learner with no plan yet, the fixture downloads, and yt-dlp as given: the fake one, or none. */
  async function materialsSetup(ytDlp: 'fake' | 'missing') {
    const ctx = await createContext({ db: await openDb({}), clock: () => NOW })
    const workDir = await mkdtemp(join(tmpdir(), 'allemni-plan-materials-'))
    const findYtDlp = vi.fn(() => (ytDlp === 'fake' ? join(import.meta.dirname, '../../..', FAKE_YT_DLP) : null))
    const api = createApi(ctx, {
      materials: { fetch: fixtureFetch(FIXTURES), workDir },
      youtube: { ytDlp: findYtDlp, tmpDir: workDir, channels: CHANNELS },
    })
    await api.completeOnboarding(onboarding)
    const user = await getFirstUser(ctx.db)
    if (!user) throw new Error('no user')
    const sources = async (kind: string) => (await listSources(ctx.db, user.id, { goalId: (await getFirstUser(ctx.db))?.activeGoalId ?? null, language: 'tr' })).filter((s) => s.kind === kind)
    /** Waits until nothing the plan started is still importing. */
    const settled = () => vi.waitFor(async () => {
      expect((await listSources(ctx.db, user.id, { goalId: (await getFirstUser(ctx.db))?.activeGoalId ?? null, language: 'tr' })).filter((s) => s.status === 'indexing')).toEqual([])
    }, { timeout: 15_000, interval: 20 })
    return { api, sources, settled, findYtDlp }
  }

  it('native audio installs Tatoeba once; a second plan does not reinstall it', async () => {
    const { api, sources, settled } = await materialsSetup('missing')
    await api.createPlan(plan({ mode: 'new' }, { materials: { native: true, clips: false } }))
    await vi.waitFor(async () => expect((await sources('tatoeba')).map((s) => s.status)).toEqual(['ready']), { timeout: 15_000, interval: 20 })
    const [installed] = await sources('tatoeba')

    await api.createPlan(plan({ mode: 'new' }, { materials: { native: true, clips: false } }))
    await settled()
    expect((await sources('tatoeba')).map((s) => s.id)).toEqual([installed?.id])
  })

  it('clips add the suggested channels to the new plan', async () => {
    const { api, sources, settled } = await materialsSetup('fake')
    await api.createPlan(plan({ mode: 'new' }, { materials: { native: false, clips: true } }))
    await vi.waitFor(async () => expect((await sources('youtube')).map((s) => s.uri)).toEqual(['https://www.youtube.com/@kanal/videos']), { timeout: 15_000, interval: 20 })
    await settled()
    expect((await sources('youtube'))[0]?.status).toBe('ready')
    expect(await sources('tatoeba')).toEqual([])
  })

  it("without a yt-dlp it can get, the plan is still created and its setup says what is missing", async () => {
    const { api, sources } = await materialsSetup('missing')
    const { plan: created } = await api.createPlan(plan({ mode: 'new' }, { materials: { native: false, clips: true } }))
    expect(created.active).toBe(false)
    await vi.waitFor(async () => expect((await api.getPlanSetup({ planId: created.id }))?.steps.slice(0, 2)).toEqual([
      { id: 'ytdlp', status: 'failed', error: 'network' },
      { id: 'channels', status: 'failed', error: 'yt_dlp_missing' },
    ]), { timeout: 15_000, interval: 20 })
    expect(await sources('youtube')).toEqual([])
  })

  it('with clips off, no channel is added and yt-dlp is never looked for', async () => {
    const { api, sources, findYtDlp } = await materialsSetup('fake')
    await api.createPlan(plan({ mode: 'new' }, { materials: { native: false, clips: false } }))
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(findYtDlp).not.toHaveBeenCalled()
    expect(await sources('youtube')).toEqual([])
  })
})

describe('a new plan keeps the one in progress (Plan 14)', { timeout: 30_000 }, () => {
  /** The active plan's memory documents, byte for byte. */
  async function docsOf(ctx: ServiceContext, userId: string, goalId: string) {
    return (await getDocs(ctx.db, userId, [goalId])).map((d) => [d.kind, d.body]).sort()
  }

  it.each([
    ['new', { mode: 'new' }],
    ['known', { mode: 'known', level: 'A1' }],
  ] as const)('createPlan (%s) leaves the plan in progress active; its memory is untouched, the new plan has its own', async (_, start) => {
    const { ctx, api, userId } = await setup()
    const first = (await api.getAppState()).activePlanId ?? ''
    await api.setActivePlan({ id: first })
    const before = await docsOf(ctx, userId, first)
    expect(before.map(([kind]) => kind)).toEqual(['recent', 'scope'])
    const { plan: made, next } = await api.createPlan(plan(start))
    expect(next).toBe('today')
    expect(made.active).toBe(false)
    expect((await api.getAppState()).activePlanId).toBe(first)
    expect((await getFirstUser(ctx.db))?.activeGoalId).toBe(first)
    expect(await docsOf(ctx, userId, first)).toEqual(before)
    expect((await docsOf(ctx, userId, made.id)).map(([kind]) => kind)).toEqual(['recent', 'scope'])
  })

  it('with "Test me" the new plan becomes active and placement runs on it', async () => {
    const { api } = await setup()
    const { plan: made, next } = await api.createPlan(plan({ mode: 'test' }, { targetLevel: 'A1' }))
    expect(next).toBe('placement')
    expect((await api.getAppState()).activePlanId).toBe(made.id)
  })

  it('with no plan in progress the new plan becomes active', async () => {
    const { api } = await setup()
    const first = (await api.getAppState()).activePlanId ?? ''
    await api.archivePlan({ id: first })
    expect((await api.getAppState()).activePlanId).toBeNull()
    const { plan: made } = await api.createPlan(plan({ mode: 'new' }))
    expect(made.active).toBe(true)
  })

  it('days are stored; left out, every day', async () => {
    const { api } = await setup()
    const { plan: weekdays } = await api.createPlan(plan({ mode: 'new' }, { days: 31 }))
    const { plan: every } = await api.createPlan(plan({ mode: 'new' }))
    expect([weekdays.days, every.days]).toEqual([31, 127])
  })

  it('updatePlan on a plan that is not active writes that plan’s scope, not the active one’s', async () => {
    const { ctx, api, userId } = await setup()
    const first = (await api.getAppState()).activePlanId ?? ''
    const { plan: other } = await api.createPlan(plan({ mode: 'new' }))
    const activeBefore = await docsOf(ctx, userId, first)
    const plans = await api.updatePlan({ id: other.id, days: 31, minutesPerDay: 45 })
    expect(plans.find((p) => p.id === other.id)?.days).toBe(31)
    const scope = (await getDocs(ctx.db, userId, [other.id])).find((d) => d.kind === 'scope')?.body
    expect(scope).toContain('45')
    expect(await docsOf(ctx, userId, first)).toEqual(activeBefore)
    expect((await api.getAppState()).activePlanId).toBe(first)
  })

  it('listPlans returns days, oldest first', async () => {
    const { api } = await setup()
    const first = (await api.getAppState()).activePlanId ?? ''
    const { plan: second } = await api.createPlan(plan({ mode: 'new' }, { days: 96 }))
    expect((await api.listPlans()).map((p) => [p.id, p.days])).toEqual([[first, 127], [second.id, 96]])
  })

  it('movePlan moves up and down; at an end the list is unchanged; another learner’s plan is not_found', async () => {
    const { api } = await setup()
    const a = (await api.getAppState()).activePlanId ?? ''
    const { plan: b } = await api.createPlan(plan({ mode: 'new' }))
    const { plan: c } = await api.createPlan(plan({ mode: 'new' }))
    const ids = (plans: { id: string }[]) => plans.map((p) => p.id)
    expect(ids(await api.movePlan({ id: c.id, direction: 'up' }))).toEqual([a, c.id, b.id])
    expect(ids(await api.movePlan({ id: a, direction: 'down' }))).toEqual([c.id, a, b.id])
    expect(ids(await api.movePlan({ id: c.id, direction: 'up' }))).toEqual([c.id, a, b.id])
    expect(ids(await api.movePlan({ id: b.id, direction: 'down' }))).toEqual([c.id, a, b.id])
    expect((await api.getAppState()).activePlanId).toBe(a)
    expect(await rejection(api.movePlan({ id: randomUUID(), direction: 'up' }))).toMatchObject({ code: 'not_found' })
  })
})
