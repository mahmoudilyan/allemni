import { describe, expect, it } from 'vitest'
import type { Graph } from '@allemni/core'
import { openDb, type Db } from '../client'
import { getContent, saveContent } from './content'
import { importGraph } from './graphs'

const node = (id: string) => ({
  id, level: 'A1', type: 'grammar' as const, knowledgeType: 'concept' as const,
  title: { en: id }, description: {}, examples: [], items: [], prerequisites: [],
  canDoRefs: [], tasks: [], sources: [], verified: true,
})
const graph = (version: number): Graph => ({
  subject: 'turkish', targetLanguage: 'tr', version, levels: ['A1'], nodes: [node('tr.a1.grammar.a'), node('tr.a1.grammar.b')],
})

async function setup(): Promise<{ db: Db; graphId: string; otherGraphId: string }> {
  const db = await openDb({})
  const { graphId } = await importGraph(db, graph(1), 'approved')
  const { graphId: otherGraphId } = await importGraph(db, graph(2), 'approved')
  return { db, graphId, otherGraphId }
}

const NOW = new Date('2026-11-11T10:00:00Z')

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('content repo', { timeout: 30_000 }, () => {
  it('round-trips, filtered by graph, nodes, locale and kind', async () => {
    const { db, graphId, otherGraphId } = await setup()
    const ex1 = { graphId, nodeId: 'tr.a1.grammar.a', locale: 'en', kind: 'exercise' as const, payload: { id: 'e1', prompt: 'p' }, now: NOW }
    await saveContent(db, [
      ex1,
      { ...ex1, nodeId: 'tr.a1.grammar.b', payload: { id: 'e2' } },
      { ...ex1, kind: 'explanation', payload: { id: 'x1' } },
      { ...ex1, locale: 'ar', payload: { id: 'e3' } },
      { ...ex1, graphId: otherGraphId, payload: { id: 'e4' } },
    ])

    const rows = await getContent(db, { graphId, nodeIds: ['tr.a1.grammar.a'], locale: 'en', kind: 'exercise' })
    expect(rows).toMatchObject([{ graphId, nodeId: 'tr.a1.grammar.a', locale: 'en', kind: 'exercise', payload: { id: 'e1', prompt: 'p' }, createdAt: NOW }])
    expect(await getContent(db, { graphId, nodeIds: [], locale: 'en', kind: 'exercise' })).toEqual([])
  })

  it('saveContent is idempotent on (graph, node, locale, kind, payload id)', async () => {
    const { db, graphId } = await setup()
    const row = { graphId, nodeId: 'tr.a1.grammar.a', locale: 'en', kind: 'exercise' as const, payload: { id: 'e1', v: 1 }, now: NOW }

    expect(await saveContent(db, [row, { ...row, payload: { id: 'e2' } }])).toBe(2)
    expect(await saveContent(db, [{ ...row, payload: { id: 'e1', v: 2 } }, { ...row, payload: { id: 'e3' } }])).toBe(1)
    expect(await saveContent(db, [])).toBe(0)

    const rows = await getContent(db, { graphId, nodeIds: ['tr.a1.grammar.a'], locale: 'en', kind: 'exercise' })
    expect(rows.map((r) => r.payload)).toEqual(expect.arrayContaining([{ id: 'e1', v: 1 }, { id: 'e2' }, { id: 'e3' }]))
    expect(rows).toHaveLength(3)
  })
})
