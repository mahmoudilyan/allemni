import { describe, expect, it } from 'vitest'
import type { Graph } from '@allemni/core'
import { openDb } from '../client'
import { createGoal, deleteGoal } from './goals'
import { importGraph } from './graphs'
import { getPlanSetup, savePlanSetup } from './plan-setup'
import { createUser } from './users'

const graph: Graph = { subject: 'turkish', targetLanguage: 'tr', version: 1, levels: ['A1', 'A2'], nodes: [] }
const learner = { displayName: 'Mahmoud', uiLocale: 'en', explanationLocale: 'ar', timeZone: 'Europe/Istanbul' }
const at = (minute: number) => new Date(Date.UTC(2026, 10, 14, 10, minute))

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('plan setup repo', { timeout: 30_000 }, () => {
  it('savePlanSetup replaces the steps of one plan; deleting the plan removes them', async () => {
    const db = await openDb({})
    const { graphId } = await importGraph(db, graph, 'approved')
    const user = (await createUser(db, learner)).id
    const goal = await createGoal(db, { userId: user, graphId, targetLevel: 'A2' })
    expect(await getPlanSetup(db, goal.id)).toBeNull()

    await savePlanSetup(db, goal.id, [{ id: 'match', status: 'pending' }], at(0))
    await savePlanSetup(db, goal.id, [{ id: 'match', status: 'running', done: 3, total: 57 }], at(1))
    expect(await getPlanSetup(db, goal.id)).toEqual({ goalId: goal.id, steps: [{ id: 'match', status: 'running', done: 3, total: 57 }], updatedAt: at(1) })

    await deleteGoal(db, user, goal.id)
    expect(await getPlanSetup(db, goal.id)).toBeNull()
  })
})
