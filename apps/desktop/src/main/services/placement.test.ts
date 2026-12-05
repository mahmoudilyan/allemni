import { randomUUID } from 'node:crypto'
import { ApiError, type OnboardingInput, type PlacementStepDTO } from '@allemni/contract'
import { placementItems, type PlacementItem } from '@allemni/core'
import { getFirstUser, listAssumed, listEvidence, openDb } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createAiRuntime } from '../ai/runtime'
import { createContext, type ServiceContext } from './context'
import { createApi } from './index'

const NOW = new Date('2026-11-11T09:00:00Z')
const DAY_MS = 86_400_000

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'ar',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: null,
  minutesPerDay: 20,
}

async function setup(): Promise<{ ctx: ServiceContext; api: ReturnType<typeof createApi>; userId: string }> {
  const db = await openDb({})
  const clock = () => NOW
  const ctx = await createContext({ db, clock, ai: await createAiRuntime({ db, clock }) })
  const api = createApi(ctx)
  await api.completeOnboarding(onboarding)
  const user = await getFirstUser(db)
  if (!user) throw new Error('no user')
  return { ctx, api, userId: user.id }
}

async function itemsFor(ctx: ServiceContext, level: string): Promise<PlacementItem[]> {
  const { graph } = await ctx.graph()
  return placementItems(graph, level, 'ar')
}

const allRight = (items: PlacementItem[]) => Object.fromEntries(items.map((i) => [i.id, i.answer]))
const allWrong = (items: PlacementItem[]) => Object.fromEntries(items.map((i) => [i.id, 'yanlış']))

function level(step: PlacementStepDTO): Extract<PlacementStepDTO, { kind: 'level' }> {
  if (step.kind !== 'level') throw new Error(`expected a level step, got ${step.kind}`)
  return step
}

async function rejection(p: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await p.then(() => null, (e: unknown) => e)
  if (!(error instanceof ApiError)) throw new Error(`expected ApiError, got ${String(error)}`)
  return error
}

describe('placement', () => {
  it('all-correct A1 + A2 with target A2 → assumed = all A1 + A2 nodes, nothing B1', async () => {
    const { ctx, api, userId } = await setup()
    const first = level(await api.startPlacement())
    expect(first).toMatchObject({ level: 'A1', levelIndex: 0, levelCount: 2 })
    expect(first.items[0]).not.toHaveProperty('answer')

    const second = level(await api.answerPlacement({ placementId: first.placementId, answers: allRight(await itemsFor(ctx, 'A1')) }))
    expect(second.level).toBe('A2')
    const done = await api.answerPlacement({ placementId: first.placementId, answers: allRight(await itemsFor(ctx, 'A2')) })

    const { graph } = await ctx.graph()
    const expected = graph.nodes.filter((n) => n.level === 'A1' || n.level === 'A2').map((n) => n.id)
    expect(done).toEqual({ kind: 'done', placementId: first.placementId, assumedCount: expected.length, stoppedAt: null })
    expect([...(await listAssumed(ctx.db, userId))].sort()).toEqual([...expected].sort())

    const evidence = await listEvidence(ctx.db, userId)
    expect(evidence).toHaveLength(12)
    expect(evidence.every((e) => e.source === 'placement' && e.checked && e.correct)).toBe(true)
  })

  it('all wrong → no assumed, roadmap unchanged', async () => {
    const { ctx, api, userId } = await setup()
    const before = await api.getRoadmap()
    const first = level(await api.startPlacement())
    const done = await api.answerPlacement({ placementId: first.placementId, answers: allWrong(await itemsFor(ctx, 'A1')) })

    expect(done).toEqual({ kind: 'done', placementId: first.placementId, assumedCount: 0, stoppedAt: 'A1' })
    expect(await listAssumed(ctx.db, userId)).toEqual(new Set())
    expect(await api.getRoadmap()).toEqual(before)
    expect(await listEvidence(ctx.db, userId)).toEqual([])
  })

  it('assumed nodes get cards with due dates spread over 21 days', async () => {
    const { ctx, api, userId } = await setup()
    const first = level(await api.startPlacement())
    await api.answerPlacement({ placementId: first.placementId, answers: allRight(await itemsFor(ctx, 'A1')) })
    await api.answerPlacement({ placementId: first.placementId, answers: allRight(await itemsFor(ctx, 'A2')) })

    const { rows } = await ctx.db.$client.query<{ node_id: string; due: string }>(
      `select node_id, fsrs->>'due' as due from cards where user_id = $1`, [userId],
    )
    const offsets = new Set(rows.map((r) => Math.round((new Date(r.due).getTime() - NOW.getTime()) / DAY_MS)))
    expect(rows.length).toBeGreaterThan(0)
    expect([...offsets].every((d) => d >= 0 && d < 21)).toBe(true)
    expect(offsets.size).toBe(21)
    expect(new Set(rows.map((r) => r.node_id)).size).toBeGreaterThan(21)
  })

  it('answering the same level twice returns the same step and records evidence once', async () => {
    const { ctx, api, userId } = await setup()
    const first = level(await api.startPlacement())
    const answers = allRight(await itemsFor(ctx, 'A1'))
    const [a, b] = await Promise.all([
      api.answerPlacement({ placementId: first.placementId, answers }),
      api.answerPlacement({ placementId: first.placementId, answers }),
    ])
    expect(b).toEqual(a)
    expect(await listEvidence(ctx.db, userId)).toHaveLength(6)
  })

  it('unknown placementId → not_found', async () => {
    const { api } = await setup()
    expect((await rejection(api.answerPlacement({ placementId: randomUUID(), answers: {} }))).code).toBe('not_found')
  })
})

describe('quick check', () => {
  it('all items right → the node is assumed, with evidence per item', async () => {
    const { ctx, api, userId } = await setup()
    const { graph } = await ctx.graph()
    const node = graph.nodes.find((n) => n.level === 'A2' && n.items.length + n.examples.length >= 3)
    if (!node) throw new Error('seed has no A2 node with three faces')

    const check = await api.startQuickCheck({ nodeId: node.id })
    expect(check.items).toHaveLength(3)
    expect(check.items.every((i) => i.nodeId === node.id)).toBe(true)
    const answers = Object.fromEntries(
      placementItems(graph, node.level, 'ar', 3 * graph.nodes.length)
        .filter((i) => check.items.some((c) => c.id === i.id))
        .map((i) => [i.id, i.answer]),
    )

    expect(await api.answerQuickCheck({ checkId: check.checkId, answers })).toEqual({ correct: 3, total: 3, assumed: true })
    expect(await listAssumed(ctx.db, userId)).toEqual(new Set([node.id]))
    const evidence = await listEvidence(ctx.db, userId)
    expect(evidence.map((e) => e.source)).toEqual(['quick_check', 'quick_check', 'quick_check'])
  })

  it('a wrong item → evidence only, nothing assumed', async () => {
    const { ctx, api, userId } = await setup()
    const check = await api.startQuickCheck({ nodeId: 'tr.a1.pronunciation.alphabet-letters' })
    const result = await api.answerQuickCheck({ checkId: check.checkId, answers: {} })
    expect(result).toEqual({ correct: 0, total: check.items.length, assumed: false })
    expect(await listAssumed(ctx.db, userId)).toEqual(new Set())
    expect(await listEvidence(ctx.db, userId)).toHaveLength(check.items.length)
  })

  it('unknown node or check → not_found', async () => {
    const { api } = await setup()
    expect((await rejection(api.startQuickCheck({ nodeId: 'tr.a1.grammar.does-not-exist' }))).code).toBe('not_found')
    expect((await rejection(api.answerQuickCheck({ checkId: randomUUID(), answers: {} }))).code).toBe('not_found')
  })
})
