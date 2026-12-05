import { describe, expect, it } from 'vitest'
import type { Graph } from '@allemni/core'
import { openDb, type Db } from '../client'
import type { DraftStep } from '../schema'
import { createGoal } from './goals'
import { importGraph } from './graphs'
import { addDraftSpend, createDraft, deleteDraft, getDraft, listDrafts, saveDraftSteps, updateDraft } from './plan-drafts'
import { createUser } from './users'

const graph: Graph = { subject: 'turkish', targetLanguage: 'tr', version: 1, levels: ['A1', 'A2'], nodes: [] }
const learner = { displayName: 'Mahmoud', uiLocale: 'en', explanationLocale: 'ar', timeZone: 'Europe/Istanbul' }
const at = (minute: number) => new Date(Date.UTC(2026, 10, 15, 10, minute))
const STEPS: DraftStep[] = [
  { id: 'sources', status: 'pending' }, { id: 'graph', status: 'pending' }, { id: 'critic', status: 'pending' }, { id: 'clips', status: 'pending' },
]

async function setup(): Promise<{ db: Db; user: string; other: string; graphId: string }> {
  const db = await openDb({})
  const { graphId } = await importGraph(db, graph, 'draft')
  return { db, user: (await createUser(db, learner)).id, other: (await createUser(db, { ...learner, displayName: 'Other' })).id, graphId }
}

const draft = (userId: string, over: Partial<Parameters<typeof createDraft>[1]> = {}) => ({
  userId, input: { kind: 'topic' as const, topic: 'Go' }, levels: ['basics', 'core'], status: 'writing' as const, steps: STEPS, updatedAt: at(0), ...over,
})

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('plan drafts repo', { timeout: 30_000 }, () => {
  it('creates a draft with no spend, reads it only for its learner', async () => {
    const { db, user, other } = await setup()
    const row = await createDraft(db, draft(user))
    expect(row).toMatchObject({ userId: user, goalId: null, guruId: null, graphId: null, name: null, intro: null, spentUsd: 0, status: 'writing', levels: ['basics', 'core'] })
    expect(await getDraft(db, user, row.id)).toEqual(row)
    expect(await getDraft(db, other, row.id)).toBeNull()
  })

  it('lists the learner’s drafts newest first; open leaves out cancelled ones and later rungs of made plans', async () => {
    const { db, user, other, graphId } = await setup()
    const goal = await createGoal(db, { userId: user, graphId, targetLevel: 'A2' })
    const a = await createDraft(db, draft(user, { createdAt: at(1) }))
    const b = await createDraft(db, draft(user, { status: 'failed', createdAt: at(2) }))
    const c = await createDraft(db, draft(user, { status: 'cancelled', createdAt: at(3) }))
    const rung = await createDraft(db, draft(user, { goalId: goal.id, createdAt: at(4) }))
    await createDraft(db, draft(other))
    expect((await listDrafts(db, user)).map((d) => d.id)).toEqual([rung.id, c.id, b.id, a.id])
    expect((await listDrafts(db, user, { open: true })).map((d) => d.id)).toEqual([b.id, a.id])
  })

  it('saves steps and patches; deleteDraft removes it', async () => {
    const { db, user, graphId } = await setup()
    const row = await createDraft(db, draft(user))
    const steps: DraftStep[] = [{ id: 'sources', status: 'done', done: 6, total: 6 }, { id: 'graph', status: 'running', done: 1, total: 2 }]
    await saveDraftSteps(db, row.id, steps, at(5))
    await updateDraft(db, row.id, { status: 'ready', name: 'Go backend', intro: 'Here is your plan', graphId, updatedAt: at(6) })
    expect(await getDraft(db, user, row.id)).toMatchObject({ steps, status: 'ready', name: 'Go backend', intro: 'Here is your plan', graphId, updatedAt: at(6) })
    expect(await deleteDraft(db, user, row.id)).toBe(true)
    expect(await getDraft(db, user, row.id)).toBeNull()
    expect(await deleteDraft(db, user, row.id)).toBe(false)
  })

  it('addDraftSpend adds, also under two concurrent calls', async () => {
    const { db, user } = await setup()
    const row = await createDraft(db, draft(user))
    await Promise.all([addDraftSpend(db, row.id, 0.25), addDraftSpend(db, row.id, 0.5)])
    await addDraftSpend(db, row.id, 0.125)
    expect((await getDraft(db, user, row.id))?.spentUsd).toBeCloseTo(0.875)
  })
})
