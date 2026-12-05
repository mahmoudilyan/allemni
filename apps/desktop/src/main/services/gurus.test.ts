import { randomUUID } from 'node:crypto'
import { ApiError, canTeach, type CreateGuruInput, INPUT_SCHEMAS, type OnboardingInput, type PlanDTO, type TaughtPlan } from '@allemni/contract'
import { FakeLlm, type LlmPort } from '@allemni/ai'
import { AHMET, type Graph, PRESET_GURUS, type PresetGuru } from '@allemni/core'
import {
  addSummary, createCardsForNode, createGoal, findPreset, getFirstUser, getGuru, type GraphMeta, importGraph, listEvidence, listGoals, nodeIdsWithCards, openDb,
  recentSummaries, recordEvidence,
} from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createAiRuntime } from '../ai/runtime'
import { createContext, type ServiceContext } from './context'
import { checkTeaches, ensurePresetGurus, resolveGuru } from './gurus'
import { createApi } from './index'

/** The value, or a failed test when it is missing. */
function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('missing')
  return v
}

const NOW = new Date('2026-11-14T09:00:00Z')

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud', locale: 'en', timeZone: 'Europe/Istanbul', targetLevel: 'A2', deadline: null, minutesPerDay: 20,
}

const nermin: CreateGuruInput = {
  name: 'Nermin Teyze', face: 'N', color: 'a', role: 'Neighbour for everyday chat', personality: 'Chatty auntie from Kadıköy.',
  speaks: ['tr'], explainsIn: [], correction: 'not_in_role_play',
  skills: [{ id: 'cefr-method', kind: 'method' }, { id: 'role-play', kind: 'helper' }], voice: null,
}

/** A learner with two Turkish plans: the one onboarding made and a second, active one. */
async function setup(db?: Awaited<ReturnType<typeof openDb>>) {
  const ctx = await createContext({ db: db ?? await openDb({}), clock: () => NOW })
  const api = createApi(ctx)
  await api.completeOnboarding(onboarding)
  await api.createPlan({ language: 'tr', explanationLocale: 'en', nativeLanguage: 'ar', targetLevel: 'B1', minutesPerDay: 20, start: { mode: 'new' }, materials: { native: false, clips: false } })
  const user = await getFirstUser(ctx.db)
  if (!user) throw new Error('no user')
  return { ctx, api, userId: user.id }
}

async function rejection(p: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await p.then(() => null, (e: unknown) => e)
  if (!(error instanceof ApiError)) throw new Error(`expected ApiError, got ${String(error)}`)
  return error
}

/** What the learner model holds; no Guru change may touch it. */
async function learnerModel(ctx: ServiceContext, userId: string) {
  return {
    evidence: (await listEvidence(ctx.db, userId)).length,
    cards: (await nodeIdsWithCards(ctx.db, userId)).size,
    summaries: (await recentSummaries(ctx.db, userId, 100)).length,
  }
}

async function someLearning(ctx: ServiceContext, userId: string, goalId: string): Promise<void> {
  const nodeId = must((await ctx.graph()).graph.nodes[0]).id
  await recordEvidence(ctx.db, { id: randomUUID(), userId, nodeId, source: 'review', correct: true, checked: true, sessionDay: '2026-11-13', at: NOW })
  await createCardsForNode(ctx.db, { userId, nodeId, faces: [{ front: 'a', back: 'b' }], now: NOW })
  await addSummary(ctx.db, { userId, goalId, kind: 'session', sessionDay: '2026-11-13', summary: { practiced: ['x'], mistakes: [], nextFocus: 'y' }, now: NOW })
}

function v2(): PresetGuru[] {
  return PRESET_GURUS.map((g) => g.id !== AHMET ? g : {
    ...g, version: 2,
    personality: { en: 'Brisk and cheerful.', ar: 'نشيط ومرح.' },
    skills: g.skills.filter((s) => s.id !== 'pronunciation'),
  })
}

describe('Gurus: every plan has one', { timeout: 60_000 }, () => {
  it('a fresh context has the five presets, Lale after Ahmet, and both plans resolve to Ahmet', async () => {
    const { api } = await setup()
    const gurus = await api.listGurus()
    expect(gurus.map((g) => [g.name, g.origin, g.editable])).toEqual([
      ['Ahmet', 'preset', false], ['Lale', 'preset', false], ['Deniz', 'preset', false], ['Kerem', 'preset', false], ['Selin', 'preset', false],
    ])
    const plans = await api.listPlans()
    expect(plans).toHaveLength(2)
    expect(plans.map((p) => p.guru)).toEqual([0, 1].map(() => ({ id: must(gurus[0]).id, name: 'Ahmet', face: 'A', color: 'a', role: 'Turkish language teacher' })))
    expect(gurus[0]).toMatchObject({
      copyOf: null, voice: null, speaks: ['tr'], explainsIn: ['en', 'ar'], correction: 'gentle',
      plans: expect.arrayContaining(plans.map((p) => ({ id: p.id, name: p.name, archived: false }))),
    })
    expect(gurus[0]?.skills[0]).toEqual({ id: 'cefr-method', kind: 'method', name: 'CEFR language method', line: 'Builds a roadmap and daily sessions', active: true })
    expect(gurus[0]?.sources).toHaveLength(7)
  })

  it('plans made before Gurus get Ahmet on the first launch; a second launch adds nothing', async () => {
    const db = await openDb({})
    const { ctx, userId } = await setup(db)
    // As if the plans came from 0012: no Guru yet.
    await db.$client.query('update goals set guru_id = null')
    const again = await createContext({ db, clock: () => NOW })
    const ahmet = await findPreset(db, AHMET)
    expect((await listGoals(db, userId)).map((g) => g.guruId)).toEqual([must(ahmet).id, must(ahmet).id])
    expect(await createApi(again).listGurus()).toHaveLength(5)
    expect(await ensurePresetGurus(db)).toEqual(await again.presets())
    expect((await ctx.db.$client.query('select count(*)::int as n from gurus')).rows).toEqual([{ n: 5 }])
    expect((await ctx.db.$client.query('select count(*)::int as n from guru_skills')).rows).toEqual([{ n: 17 }])
  })

  it('no preset can be deleted', async () => {
    const { api } = await setup()
    for (const g of await api.listGurus()) {
      expect(await rejection(api.deleteGuru({ id: g.id }))).toMatchObject({ code: 'invalid_input', message: 'preset' })
    }
  })

  it('deleting a Guru sends its plans back to Ahmet and leaves what was learned', async () => {
    const { ctx, api, userId } = await setup()
    const [plan] = await api.listPlans()
    await someLearning(ctx, userId, must(plan).id)
    const before = await learnerModel(ctx, userId)
    const progress = await api.getProgress()

    const mine = await api.createGuru(nermin)
    expect(mine).toMatchObject({ origin: 'user', editable: true, copyOf: null, name: 'Nermin Teyze', sources: [], plans: [] })
    const plans = await api.setPlanGuru({ planId: must(plan).id, guruId: mine.id })
    expect(plans.find((p) => p.id === must(plan).id)?.guru).toMatchObject({ id: mine.id, name: 'Nermin Teyze' })
    expect((await api.getGuru({ id: mine.id })).plans).toEqual([{ id: must(plan).id, name: must(plan).name, archived: false }])

    const left = await api.deleteGuru({ id: mine.id })
    expect(left.map((g) => g.name)).toEqual(['Ahmet', 'Lale', 'Deniz', 'Kerem', 'Selin'])
    expect((await api.listPlans()).find((p) => p.id === must(plan).id)?.guru.name).toBe('Ahmet')
    expect(await learnerModel(ctx, userId)).toEqual(before)
    expect(await api.getProgress()).toEqual(progress)
    expect(await rejection(api.getGuru({ id: mine.id }))).toMatchObject({ code: 'not_found' })
  })

  it('resolveGuru gives a plan its Guru, and Ahmet for none', async () => {
    const { ctx } = await setup()
    expect((await resolveGuru(ctx, null)).presetId).toBe(AHMET)
    expect((await resolveGuru(ctx, { guruId: null })).presetId).toBe(AHMET)
    expect((await resolveGuru(ctx, { guruId: randomUUID() })).presetId).toBe(AHMET)
    const deniz = await findPreset(ctx.db, 'deniz')
    expect(await resolveGuru(ctx, { guruId: must(deniz).id })).toMatchObject({ name: 'Deniz', skills: expect.any(Array) })
  })
})

describe('Gurus: presets update, copies and the learner’s choices stay', { timeout: 60_000 }, () => {
  it('Ahmet v2 changes his character and skills, keeps the chosen voice; a copy of v1 stays v1', async () => {
    const { ctx, api } = await setup()
    const ahmet = must((await api.listGurus())[0])
    expect((await api.updateGuru({ id: ahmet.id, voice: { provider: 'google', voiceName: 'tr-TR-Wavenet-B' } })).voice)
      .toEqual({ provider: 'google', voiceName: 'tr-TR-Wavenet-B' })
    const copy = await api.copyGuru({ id: ahmet.id })
    expect(copy).toMatchObject({ origin: 'copy', copyOf: 'Ahmet', name: 'Ahmet', editable: true, voice: { provider: 'google', voiceName: 'tr-TR-Wavenet-B' }, plans: [] })
    expect(copy.sources).toEqual(ahmet.sources)

    await ensurePresetGurus(ctx.db, v2())

    const updated = await api.getGuru({ id: ahmet.id })
    expect(updated.personality).toBe('Brisk and cheerful.')
    expect(updated.skills.map((s) => s.id)).toEqual(['cefr-method', 'role-play', 'placement'])
    expect(updated.voice).toEqual({ provider: 'google', voiceName: 'tr-TR-Wavenet-B' })
    const kept = await api.getGuru({ id: copy.id })
    expect(kept.personality).toBe(ahmet.personality)
    expect(kept.skills.map((s) => s.id)).toEqual(['cefr-method', 'role-play', 'pronunciation', 'placement'])
    // Plans keep their Guru through an update.
    expect((await api.listPlans()).every((p) => p.guru.id === ahmet.id)).toBe(true)
    // An older file never downgrades.
    await ensurePresetGurus(ctx.db)
    expect((await api.getGuru({ id: ahmet.id })).personality).toBe('Brisk and cheerful.')
  })

  it('copyGuru moves the preset’s plans only when asked', async () => {
    const { api } = await setup()
    const ahmet = must((await api.listGurus())[0])
    const stay = await api.copyGuru({ id: ahmet.id, movePlans: false })
    expect((await api.listPlans()).map((p) => p.guru.id)).toEqual([ahmet.id, ahmet.id])
    const move = await api.copyGuru({ id: ahmet.id, movePlans: true })
    expect((await api.listPlans()).map((p) => p.guru.id)).toEqual([move.id, move.id])
    expect((await api.getGuru({ id: move.id })).plans).toHaveLength(2)
    expect((await api.getGuru({ id: stay.id })).plans).toHaveLength(0)
    expect(await rejection(api.copyGuru({ id: move.id }))).toMatchObject({ code: 'invalid_input', message: 'not_preset' })
  })

  it('a preset takes only a voice', async () => {
    const { api } = await setup()
    const ahmet = must((await api.listGurus())[0])
    expect(await rejection(api.updateGuru({ id: ahmet.id, personality: 'x' }))).toMatchObject({ code: 'invalid_input', message: 'preset' })
    expect(await rejection(api.updateGuru({ id: ahmet.id, name: 'Ahmet Bey', voice: null }))).toMatchObject({ code: 'invalid_input', message: 'preset' })
    expect((await api.updateGuru({ id: ahmet.id, voice: { provider: 'mac' } })).voice).toEqual({ provider: 'mac' })
    expect((await api.updateGuru({ id: ahmet.id, voice: null })).voice).toBeNull()
  })

  it('a learner’s Guru changes any field; another’s or an unknown one is not_found', async () => {
    const { api } = await setup()
    const mine = await api.createGuru(nermin)
    const changed = await api.updateGuru({ id: mine.id, personality: 'Quiet.', skills: [{ id: 'cefr-method', kind: 'method' }], voice: { provider: 'elevenlabs', voiceId: 'ayse' } })
    expect(changed).toMatchObject({ personality: 'Quiet.', voice: { provider: 'elevenlabs', voiceId: 'ayse' }, name: 'Nermin Teyze' })
    expect(changed.skills.map((s) => s.id)).toEqual(['cefr-method'])
    expect(await rejection(api.updateGuru({ id: randomUUID(), personality: 'x' }))).toMatchObject({ code: 'not_found' })
  })
})

describe('Gurus: plans, languages and limits', { timeout: 60_000 }, () => {
  it('a Guru must speak the plan’s language (cannot_teach)', async () => {
    const { ctx, api, userId } = await setup()
    const [plan] = await api.listPlans()
    const deniz = must((await api.listGurus()).find((g) => g.name === 'Deniz'))
    await someLearning(ctx, userId, must(plan).id)
    const progress = await api.getProgress()

    expect(await rejection(api.setPlanGuru({ planId: must(plan).id, guruId: deniz.id }))).toMatchObject({ code: 'invalid_input', message: 'cannot_teach' })
    const mine = await api.createGuru(nermin)
    const plans = await api.setPlanGuru({ planId: must(plan).id, guruId: mine.id })
    expect(plans.find((p) => p.id === must(plan).id)?.guru.id).toBe(mine.id)
    expect(await api.getProgress()).toEqual(progress)

    expect(await rejection(api.setPlanGuru({ planId: randomUUID(), guruId: mine.id }))).toMatchObject({ code: 'not_found' })
    expect(await rejection(api.setPlanGuru({ planId: must(plan).id, guruId: randomUUID() }))).toMatchObject({ code: 'not_found' })
  })

  it('getGuru speaks the interface language for presets', async () => {
    const { api } = await setup()
    await api.setLocale({ locale: 'ar', scope: 'ui' })
    const ahmet = await api.getGuru({ id: must((await api.listGurus())[0]).id })
    expect(ahmet).toMatchObject({ role: 'معلّم اللغة التركية', name: 'Ahmet' })
    expect(ahmet.skills[0]?.name).toBe('منهج اللغة حسب الإطار الأوروبي')
    expect((await api.listPlans())[0]?.guru.role).toBe('معلّم اللغة التركية')
  })

  it('a learner has at most 50 Gurus of their own', async () => {
    const { api } = await setup()
    for (let i = 0; i < 50; i++) await api.createGuru({ ...nermin, name: `Guru ${i}` })
    expect(await rejection(api.createGuru(nermin))).toMatchObject({ code: 'invalid_input', message: 'too_many' })
  })
})

describe('Gurus for topic and language plans (Review Focus 6)', { timeout: 60_000 }, () => {
  const STAGES = ['basics', 'core', 'applied', 'mastery']
  const topicGraph = (subject: string): Graph => ({
    subject, targetLanguage: null, version: 1, levels: STAGES,
    nodes: [{
      id: `t${subject.slice(-5)}.basics.concept.variables`, level: 'basics', type: 'concept', knowledgeType: 'concept', title: { en: 'Variables' },
      description: { en: 'Names for values.' }, examples: [], items: [], prerequisites: [], canDoRefs: [], tasks: [], sources: [], verified: false, support: 'none',
    }],
  })
  const meta = (kind: 'language' | 'topic', code: string): GraphMeta => ({
    kind, topic: kind === 'topic' ? 'Backend engineering with Go' : null, code, written: [], sources: [], critic: [], reference: null,
  })

  /** A topic plan and a German plan beside the Turkish ones; neither is active. */
  async function plans() {
    const s = await setup()
    const topic = await importGraph(s.ctx.db, topicGraph('gen-go-abcde'), 'draft', { origin: 'generated', ownerId: s.userId, meta: meta('topic', 'GO') })
    const goPlan = await createGoal(s.ctx.db, { userId: s.userId, graphId: topic.graphId, kind: 'topic', topic: 'Backend engineering with Go', targetLevel: 'applied' })
    const german = await importGraph(s.ctx.db, { subject: 'gen-de-test', targetLanguage: 'de', version: 1, levels: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'], nodes: [] }, 'draft', {
      origin: 'generated', ownerId: s.userId, meta: meta('language', 'DE'),
    })
    const dePlan = await createGoal(s.ctx.db, { userId: s.userId, graphId: german.graphId, targetLevel: 'B1', nativeLanguage: 'ar' })
    const gurus = await s.api.listGurus()
    const named = (name: string) => must(gurus.find((g) => g.name === name))
    const turkish = must((await s.api.listPlans()).find((p) => p.kind === 'language' && p.language === 'tr'))
    return { ...s, goPlan, dePlan, turkish, named }
  }

  it('Deniz takes an English topic plan, Selin an Arabic-explained one; Ahmet no topic plan, Deniz not the Turkish plan', async () => {
    const { api, goPlan, turkish, named } = await plans()
    const guruOf = (list: PlanDTO[], id: string) => list.find((p) => p.id === id)?.guru.name
    expect(guruOf(await api.setPlanGuru({ planId: goPlan.id, guruId: named('Deniz').id }), goPlan.id)).toBe('Deniz')
    expect(await rejection(api.setPlanGuru({ planId: goPlan.id, guruId: named('Ahmet').id }))).toMatchObject({ code: 'invalid_input', message: 'cannot_teach' })
    expect(await rejection(api.setPlanGuru({ planId: turkish.id, guruId: named('Deniz').id }))).toMatchObject({ code: 'invalid_input', message: 'cannot_teach' })

    await api.setLocale({ locale: 'ar', scope: 'explanation' })
    expect(await rejection(api.setPlanGuru({ planId: goPlan.id, guruId: named('Deniz').id }))).toMatchObject({ message: 'cannot_teach' })
    expect(guruOf(await api.setPlanGuru({ planId: goPlan.id, guruId: named('Selin').id }), goPlan.id)).toBe('Selin')
  })

  it('a learner’s own Guru with the project method who explains in English may teach an English topic plan', async () => {
    const { api, goPlan } = await plans()
    const mentor = await api.createGuru({ ...nermin, name: 'Mentor', speaks: ['tr'], explainsIn: ['en'], skills: [{ id: 'project-method', kind: 'method' }] })
    expect((await api.setPlanGuru({ planId: goPlan.id, guruId: mentor.id })).find((p) => p.id === goPlan.id)?.guru.id).toBe(mentor.id)
  })

  it('Lale can take a German plan, and Ahmet cannot', async () => {
    const { api, dePlan, named } = await plans()
    expect(await rejection(api.setPlanGuru({ planId: dePlan.id, guruId: named('Ahmet').id }))).toMatchObject({ message: 'cannot_teach' })
    expect((await api.setPlanGuru({ planId: dePlan.id, guruId: named('Lale').id })).find((p) => p.id === dePlan.id)?.guru.name).toBe('Lale')
  })

  it('the contract’s canTeach agrees with checkTeaches', async () => {
    const { ctx, named } = await plans()
    const rows = Object.fromEntries(await Promise.all(['Ahmet', 'Lale', 'Deniz', 'Selin'].map(async (n) => [n, must(await getGuru(ctx.db, (await getFirstUser(ctx.db))?.id ?? '', named(n).id))] as const)))
    const cases: [string, TaughtPlan][] = [
      ['Ahmet', { kind: 'language', language: 'tr', explanationLocale: 'en' }],
      ['Ahmet', { kind: 'language', language: 'de', explanationLocale: 'en' }],
      ['Lale', { kind: 'language', language: 'de', explanationLocale: 'ar' }],
      ['Lale', { kind: 'topic', language: null, explanationLocale: 'en' }],
      ['Ahmet', { kind: 'topic', language: null, explanationLocale: 'en' }],
      ['Deniz', { kind: 'topic', language: null, explanationLocale: 'en' }],
      ['Deniz', { kind: 'topic', language: null, explanationLocale: 'ar' }],
      ['Selin', { kind: 'topic', language: null, explanationLocale: 'ar' }],
    ]
    const outcomes = cases.map(([name, plan]) => {
      let allowed = true
      try {
        checkTeaches(must(rows[name]), plan)
      } catch (e) {
        if (!(e instanceof ApiError) || e.message !== 'cannot_teach') throw e
        allowed = false
      }
      return [name, allowed, canTeach(named(name), plan)]
    })
    expect(outcomes.map(([, a, b]) => a === b)).toEqual(cases.map(() => true))
    expect(outcomes.map(([, a]) => a)).toEqual([true, false, true, false, false, true, false, true])
  })
})

describe('greetGuru', { timeout: 60_000 }, () => {
  const draft = { name: 'Nermin Teyze', role: 'Neighbour for everyday chat', personality: 'Chatty auntie from Kadıköy.', speaks: ['tr'], explainsIn: [], correction: 'gentle' as const }

  async function withLlm(llm?: LlmPort) {
    const db = await openDb({})
    const ctx = await createContext({ db, clock: () => NOW, ai: await createAiRuntime({ db, clock: () => NOW, override: llm }) })
    const api = createApi(ctx)
    await api.completeOnboarding(onboarding)
    return api
  }

  it('with AI, one in-character json call; returns the model’s text as generated', async () => {
    const llm = new FakeLlm({ json: () => ({ text: 'Hoş geldin canım! Çay koydum, başlayalım mı?' }) })
    const api = await withLlm(llm)
    expect(await api.greetGuru(draft)).toEqual({ text: 'Hoş geldin canım! Çay koydum, başlayalım mı?', lang: 'tr', generated: true })
    const [call] = llm.calls
    expect(call).toMatchObject({ kind: 'json', task: 'tutor' })
    expect(call?.system.startsWith('You are Nermin Teyze, Neighbour for everyday chat.')).toBe(true)
    expect(call?.system).toContain('in Turkish. Do not use the learner\'s name.')
  })

  it('without AI, or when the call fails, the fixed greeting in the Guru’s first language', async () => {
    expect(await (await withLlm()).greetGuru(draft)).toEqual({ text: 'Merhaba! Ben Nermin Teyze. Hazırsan başlayalım.', lang: 'tr', generated: false })
    const failing = await withLlm(new FakeLlm({ json: () => 'unavailable' }))
    expect(await failing.greetGuru({ ...draft, speaks: ['en'] })).toEqual({ text: 'Hi, I\'m Nermin Teyze. Ready when you are.', lang: 'en', generated: false })
    expect((await failing.greetGuru({ ...draft, speaks: ['de'] })).text).toBe('Hi, I\'m Nermin Teyze. Ready when you are.')
  })

  it('the name is cleaned and capped; a 41-character name is rejected at the boundary', async () => {
    const api = await withLlm()
    const greeting = await api.greetGuru({ ...draft, name: `Ner‮min ${'x'.repeat(60)}` })
    expect(greeting.text).not.toContain('‮')
    expect(greeting.text).toContain(`Ben Nermin ${'x'.repeat(32)}…`)
    expect(INPUT_SCHEMAS.greetGuru.safeParse({ ...draft, name: 'n'.repeat(41) }).success).toBe(false)
    expect(INPUT_SCHEMAS.greetGuru.safeParse({ ...draft, name: 'n'.repeat(40) }).success).toBe(true)
  })
})
