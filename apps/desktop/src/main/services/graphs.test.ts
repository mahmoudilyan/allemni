import { randomUUID } from 'node:crypto'
import { FakeLlm, type ChatRequest } from '@allemni/ai'
import type { OnboardingInput } from '@allemni/contract'
import { type Graph, type GraphNode, localDayKey } from '@allemni/core'
import {
  appendNodes, createGoal, getFirstUser, type GraphMeta, importGraph, openDb, recordEvidence, saveContent,
} from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createAiRuntime } from '../ai/runtime'
import { createContext, type ServiceContext } from './context'
import { createApi } from './index'
import { scopeOf } from './library'

const NOW = new Date('2026-11-15T09:00:00Z')
const DAY_MS = 86_400_000

const onboarding: OnboardingInput = { displayName: 'Mahmoud', locale: 'en', timeZone: 'Europe/Istanbul', targetLevel: 'A2', deadline: null, minutesPerDay: 20 }

const node = (id: string, level: string, prerequisites: string[] = [], over: Partial<GraphNode> = {}): GraphNode => ({
  id, level, type: 'grammar', knowledgeType: 'concept', title: { en: id.split('.').at(-1) ?? id }, description: { en: `About ${id}` },
  examples: [{ target: 'der Tisch', gloss: { en: 'the table' } }], items: [{ target: 'der', gloss: { en: 'the (m.)' } }, { target: 'die', gloss: { en: 'the (f.)' } }],
  prerequisites, canDoRefs: [], tasks: [], sources: [], verified: false, support: 'cited', ...over,
})

/** A small generated German graph: two rungs written of three. */
const german: Graph = {
  subject: 'gen-de-test', targetLanguage: 'de', version: 1, levels: ['A1', 'A2', 'B1'],
  nodes: [
    node('de.a1.grammar.articles', 'A1'),
    node('de.a1.vocab_set.greetings', 'A1', [], { type: 'vocab_set', knowledgeType: 'memory', items: [{ target: 'Hallo', gloss: { en: 'hello' } }], support: 'none' }),
    node('de.a2.grammar.dative', 'A2', ['de.a1.grammar.articles']),
  ],
}
const meta = (written: string[]): GraphMeta => ({ kind: 'language', topic: null, code: 'DE', written, sources: [], critic: [], reference: null })

/** A topic graph whose node evidence must never count in a language plan. */
const topic: Graph = {
  subject: 'gen-go-test', targetLanguage: null, version: 1, levels: ['basics', 'core', 'applied', 'mastery'],
  nodes: [node('tabc12.basics.concept.variables', 'basics', [], { type: 'concept' })],
}

async function setup(o: { llm?: FakeLlm } = {}) {
  const db = await openDb({})
  const clock = () => NOW
  const voices = [{ name: 'Anna', lang: 'de_DE' }, { name: 'Yelda', lang: 'tr_TR' }]
  const ctx = await createContext({
    db, clock, ai: await createAiRuntime({ db, clock, override: o.llm }),
    tts: { voices: async () => voices, synthesize: async () => ({ error: 'voice_missing' }) },
  })
  const api = createApi(ctx)
  const state = await api.completeOnboarding(onboarding)
  const user = await getFirstUser(db)
  if (!user || !state.activePlanId) throw new Error('no learner')
  return { ctx, api, user, turkishPlanId: state.activePlanId, seedGraphId: state.subject.graphId }
}

async function germanPlan(ctx: ServiceContext, userId: string) {
  const { graphId } = await importGraph(ctx.db, german, 'draft', { origin: 'generated', ownerId: userId, meta: meta(['A1', 'A2']) })
  const goal = await createGoal(ctx.db, { userId, graphId, targetLevel: 'B1', nativeLanguage: 'ar' })
  return { graphId, goalId: goal.id }
}

describe('each plan reads its own graph', { timeout: 60_000 }, () => {
  it('switching the active plan switches the roadmap, subject, explanations, voice, library scope and talk language', async () => {
    const llm = new FakeLlm({ chat: () => 'Hallo!', json: () => ({ mistakes: [] }) })
    const { ctx, api, user, turkishPlanId, seedGraphId } = await setup({ llm })
    const de = await germanPlan(ctx, user.id)
    await saveContent(ctx.db, [{ graphId: de.graphId, nodeId: 'de.a1.grammar.articles', locale: 'en', kind: 'explanation', payload: { id: 'x', text: 'Der, die, das.' }, now: NOW }])

    const turkish = {
      roadmap: await api.getRoadmap(),
      state: await api.getAppState(),
      voice: (await api.getVoiceStatus()).tts,
      scope: await scopeOf(ctx, user),
    }
    expect(turkish.state.subject).toMatchObject({ graphId: seedGraphId, targetLanguage: 'tr', kind: 'language' })
    expect(turkish.voice.lang).toBe('tr')

    await api.setActivePlan({ id: de.goalId })
    const roadmap = await api.getRoadmap()
    expect(roadmap.levels.map((l) => [l.level, l.nodes.map((n) => n.nodeId)])).toEqual([
      ['A1', ['de.a1.grammar.articles', 'de.a1.vocab_set.greetings']],
      ['A2', ['de.a2.grammar.dative']],
      ['B1', []],
    ])
    // The roadmap marks a generated topic no source backs; a sourced one, and every seed topic, carry nothing.
    expect(roadmap.levels[0]?.nodes.map((n) => n.unsourced)).toEqual([undefined, true])
    expect((await api.getAppState()).subject).toEqual({ graphId: de.graphId, subject: 'gen-de-test', targetLanguage: 'de', levels: ['A1', 'A2', 'B1'], kind: 'language' })
    expect((await ctx.graph()).graphId).toBe(de.graphId)
    const articles = german.nodes[0] as GraphNode
    expect(await ctx.content.explanation(articles, 'en')).toMatchObject({ text: 'Der, die, das.', source: 'generated' })
    expect((await api.getVoiceStatus()).tts).toMatchObject({ lang: 'de', voice: 'Anna' })
    expect(await scopeOf(ctx, user)).toEqual({ goalId: de.goalId, language: 'de' })

    await api.startTalk({ nodeIds: ['de.a1.grammar.articles'] })
    const chat = llm.calls.find((c): c is { kind: 'chat' } & ChatRequest => c.kind === 'chat')
    // The persona is still Ahmet's (a Guru for German comes in a later task); the lesson itself is German.
    expect(chat?.system).toContain('You are talking with a learner at level A1 in German.')
    expect(chat?.system).not.toContain('in Turkish.')

    const plans = await api.listPlans()
    expect(plans.find((p) => p.id === de.goalId)).toMatchObject({
      language: 'de', code: 'DE', origin: 'generated', kind: 'language', topic: null, active: true,
      ladder: [{ level: 'A1', state: 'now', topics: 2 }, { level: 'A2', state: 'next', topics: 1 }, { level: 'B1', state: 'unwritten', topics: 0 }],
    })

    await api.setActivePlan({ id: turkishPlanId })
    expect(await api.getRoadmap()).toEqual(turkish.roadmap)
    expect(await api.getAppState()).toEqual({ ...turkish.state, plans: await api.listPlans() })
    expect((await api.getVoiceStatus()).tts).toEqual(turkish.voice)
    expect(await scopeOf(ctx, user)).toEqual(turkish.scope)
    expect((await ctx.graph()).graphId).toBe(seedGraphId)
    expect(await ctx.content.explanation(articles, 'en')).toMatchObject({ source: 'node' })
  })

  it('graphOf reads any plan’s graph and seed() is always the bundled course', async () => {
    const { ctx, user, seedGraphId } = await setup()
    const de = await germanPlan(ctx, user.id)
    expect((await ctx.graphOf({ graphId: de.graphId })).graph.targetLanguage).toBe('de')
    expect((await ctx.seed()).graphId).toBe(seedGraphId)
    expect((await ctx.seed()).graph.targetLanguage).toBe('tr')
    expect((await ctx.graph()).graphId).toBe(seedGraphId)
  })

  it('evidence on a topic node never counts in the Turkish plan', async () => {
    const { ctx, api, user, turkishPlanId } = await setup()
    await importGraph(ctx.db, topic, 'draft', { origin: 'generated', ownerId: user.id, meta: { ...meta(['basics']), kind: 'topic', topic: 'Go', code: 'GO' } })
    const before = (await api.listPlans()).find((p) => p.id === turkishPlanId)?.progress
    const progressBefore = await api.getProgress()
    for (const days of [3, 1]) {
      const at = new Date(NOW.getTime() - days * DAY_MS)
      await recordEvidence(ctx.db, {
        id: randomUUID(), userId: user.id, nodeId: 'tabc12.basics.concept.variables', source: 'review', correct: true, checked: true, sessionDay: localDayKey(at, user.timeZone), at,
      })
    }
    expect((await api.listPlans()).find((p) => p.id === turkishPlanId)?.progress).toEqual(before)
    expect((await api.getProgress()).mastered).toEqual(progressBefore.mastered)
  })

  it('a graph that grew is read again after graphChanged', async () => {
    const { ctx, api, user } = await setup()
    const de = await germanPlan(ctx, user.id)
    await api.setActivePlan({ id: de.goalId })
    expect((await api.getRoadmap()).levels.find((l) => l.level === 'B1')?.nodes).toEqual([])

    await appendNodes(ctx.db, de.graphId, [node('de.b1.grammar.konjunktiv', 'B1', ['de.a2.grammar.dative'])], meta(['A1', 'A2', 'B1']))
    // Still cached until told.
    expect((await api.getRoadmap()).levels.find((l) => l.level === 'B1')?.nodes).toEqual([])
    ctx.graphChanged(de.graphId)
    expect((await api.getRoadmap()).levels.find((l) => l.level === 'B1')?.nodes.map((n) => n.nodeId)).toEqual(['de.b1.grammar.konjunktiv'])
    expect((await api.listPlans()).find((p) => p.id === de.goalId)?.ladder.at(-1)).toEqual({ level: 'B1', state: 'next', topics: 1 })
  })

  it('a plan’s Guru must speak the plan’s own language', async () => {
    const { ctx, api, user, turkishPlanId } = await setup()
    const de = await germanPlan(ctx, user.id)
    const ahmet = (await api.listGurus()).find((g) => g.name === 'Ahmet')
    if (!ahmet) throw new Error('no Ahmet')
    await expect(api.setPlanGuru({ planId: de.goalId, guruId: ahmet.id })).rejects.toThrow(/cannot_teach/)
    await expect(api.setPlanGuru({ planId: turkishPlanId, guruId: ahmet.id })).resolves.toBeDefined()
  })

  it('updatePlan checks levels against the plan’s own graph', async () => {
    const { ctx, api, user } = await setup()
    const de = await germanPlan(ctx, user.id)
    await expect(api.updatePlan({ id: de.goalId, targetLevel: 'C1' })).rejects.toThrow(/Unknown level C1/)
    await expect(api.updatePlan({ id: de.goalId, nativeLanguage: 'de' })).rejects.toThrow(/Native language/)
    expect((await api.updatePlan({ id: de.goalId, targetLevel: 'A2' })).find((p) => p.id === de.goalId)?.targetLevel).toBe('A2')
  })

  it('listLanguages: without AI only the bundled Turkish course can be planned; with AI, all six', async () => {
    const off = await setup()
    expect(await off.api.listLanguages()).toEqual([
      { language: 'tr', available: true, offline: true },
      ...['en', 'ar', 'de', 'es', 'fr'].map((language) => ({ language, available: false, offline: false })),
    ])
    const on = await setup({ llm: new FakeLlm({}) })
    expect((await on.api.listLanguages()).map((l) => [l.language, l.available, l.offline])).toEqual([
      ['tr', true, true], ['en', true, false], ['ar', true, false], ['de', true, false], ['es', true, false], ['fr', true, false],
    ])
  })
})
