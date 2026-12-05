import { describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'
import type { Graph } from '@allemni/core'
import { openDb, type Db } from '../client'
import { createCard } from './cards'
import { recordEvidence } from './evidence'
import { importGraph } from './graphs'
import { migrateUserToGraph, saveGraphMigration } from './migrate-graph'
import { recordMistake } from './mistakes'

const USER = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const A = 'tr.a1.grammar.a'
const B = 'tr.a1.grammar.b'
const KEEP = 'tr.a1.grammar.keep'
const AT = new Date('2026-11-11T10:00:00Z')

const node = (id: string) => ({
  id, level: 'A1', type: 'grammar' as const, knowledgeType: 'concept' as const,
  title: { en: id }, description: {}, examples: [], items: [], prerequisites: [],
  canDoRefs: [], tasks: [], sources: [], verified: true,
})

const graph = (version: number, ids: string[]): Graph => ({
  subject: 'turkish', targetLanguage: 'tr', version, levels: ['A1'], nodes: ids.map(node),
})

let seq = 0
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`

async function learn(db: Db, userId: string, nodeId: string): Promise<void> {
  await createCard(db, { userId, nodeId, front: nodeId, back: nodeId, now: AT })
  await recordEvidence(db, { id: uuid(), userId, nodeId, source: 'review', correct: true, checked: true, sessionDay: '2026-11-11', at: AT })
}

const rows = async (db: Db, table: string) =>
  (await db.execute(sql.raw(`select user_id, node_id from ${table} order by user_id, node_id`))).rows

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('migrateUserToGraph', { timeout: 30_000 }, () => {
  it('merged nodes keep both evidence sets under new id', async () => {
    const db = await openDb({})
    const { graphId: v1 } = await importGraph(db, graph(1, [A, B, KEEP]), 'approved')
    const { graphId: v2 } = await importGraph(db, graph(2, [A, KEEP]), 'approved')
    await saveGraphMigration(db, v1, v2, { [B]: { kind: 'merged_into', to: A } })
    await learn(db, USER, A)
    await learn(db, USER, B)
    await learn(db, USER, KEEP)
    await recordMistake(db, USER, { id: uuid(), nodeId: B, kind: 'slip', utterance: 'x', correction: 'y', source: 'chat', at: AT })
    await learn(db, OTHER, B)

    expect(await migrateUserToGraph(db, USER, v1, v2)).toEqual({ cards: 1, evidence: 1, mistakes: 1 })

    expect(await rows(db, 'evidence')).toEqual([
      { user_id: USER, node_id: A }, { user_id: USER, node_id: A }, { user_id: USER, node_id: KEEP },
      { user_id: OTHER, node_id: B },
    ])
    expect(await rows(db, 'cards')).toEqual([
      { user_id: USER, node_id: A }, { user_id: USER, node_id: A }, { user_id: USER, node_id: KEEP },
      { user_id: OTHER, node_id: B },
    ])
    expect(await rows(db, 'mistakes')).toEqual([{ user_id: USER, node_id: A }])
  })

  it('removed node deletes cards but keeps evidence', async () => {
    const db = await openDb({})
    const { graphId: v1 } = await importGraph(db, graph(1, [A, B]), 'approved')
    const { graphId: v2 } = await importGraph(db, graph(2, [A]), 'approved')
    await saveGraphMigration(db, v1, v2, { [B]: { kind: 'removed' } })
    await learn(db, USER, A)
    await learn(db, USER, B)
    await recordMistake(db, USER, { id: uuid(), nodeId: B, kind: 'slip', utterance: 'x', correction: 'y', source: 'chat', at: AT })

    expect(await migrateUserToGraph(db, USER, v1, v2)).toEqual({ cards: 1, evidence: 1, mistakes: 1 })

    expect(await rows(db, 'cards')).toEqual([{ user_id: USER, node_id: A }])
    expect(await rows(db, 'evidence')).toEqual([{ user_id: USER, node_id: `removed:${B}` }, { user_id: USER, node_id: A }])
    expect(await rows(db, 'mistakes')).toEqual([{ user_id: USER, node_id: `removed:${B}` }])
  })

  it('saveGraphMigration refuses while ids are unmapped', async () => {
    const db = await openDb({})
    const { graphId: v1 } = await importGraph(db, graph(1, [A, B]), 'approved')
    const { graphId: v2 } = await importGraph(db, graph(2, [A]), 'approved')
    await expect(saveGraphMigration(db, v1, v2, {})).rejects.toThrow(B)
    await expect(migrateUserToGraph(db, USER, v1, v2)).rejects.toThrow(/no migration/i)
  })
})
