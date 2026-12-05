import { describe, expect, it } from 'vitest'
import type { Graph } from '@allemni/core'
import { openDb } from '../client'
import { createGoal } from './goals'
import { importGraph } from './graphs'
import { journeyClipCounts, listJourneyMedia, replaceJourneyMedia } from './journey'
import { createSource, deleteSource, insertChunks } from './library'
import { createUser } from './users'

const graph: Graph = { subject: 'turkish', targetLanguage: 'tr', version: 1, levels: ['A1', 'A2'], nodes: [] }
const learner = { displayName: 'Mahmoud', uiLocale: 'en', explanationLocale: 'ar', timeZone: 'Europe/Istanbul' }

async function world() {
  const db = await openDb({})
  const { graphId } = await importGraph(db, graph, 'approved')
  const userId = (await createUser(db, learner)).id
  const goal = await createGoal(db, { userId, graphId, targetLevel: 'A2' })
  const source = await createSource(db, { userId, goalId: null, kind: 'youtube', title: 'Kanal', language: 'tr' })
  const meta = (videoId: string) => ({ videoId, startMs: 1000, endMs: 3000, auto: false })
  await insertChunks(db, source.id, [
    { ord: 0, text: 'Evde kimse yok.', norm: 'evde kimse yok', meta: meta('aaaaaaaaaaa') },
    { ord: 1, text: 'Ev büyük.', norm: 'ev büyük', meta: meta('bbbbbbbbbbb') },
  ])
  const { rows } = await db.$client.query<{ id: string; text: string }>('select id, text from library_chunks order by ord')
  const chunk = (text: string) => rows.find((r) => r.text === text)?.id ?? ''
  return { db, userId, goal, source, chunk }
}

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('journey media repo', { timeout: 30_000 }, () => {
  it('replaces a plan’s picks whole and lists one topic’s in rank order, with the chunk and its source', async () => {
    const { db, goal, chunk } = await world()
    await replaceJourneyMedia(db, goal.id, [
      { nodeId: 'tr.a1.x', kind: 'clip', chunkId: chunk('Ev büyük.'), phrase: 'ev', rank: 1 },
      { nodeId: 'tr.a1.x', kind: 'clip', chunkId: chunk('Evde kimse yok.'), phrase: 'ev', rank: 0 },
      { nodeId: 'tr.a1.y', kind: 'clip', chunkId: chunk('Ev büyük.'), phrase: 'büyük', rank: 0 },
    ])
    const listed = await listJourneyMedia(db, goal.id, 'tr.a1.x')
    expect(listed.map((r) => [r.kind, r.text, r.rank, r.sourceTitle])).toEqual([
      ['clip', 'Evde kimse yok.', 0, 'Kanal'],
      ['clip', 'Ev büyük.', 1, 'Kanal'],
    ])
    expect(listed[0]?.meta).toMatchObject({ videoId: 'aaaaaaaaaaa' })
    expect(await journeyClipCounts(db, goal.id)).toEqual(new Map([['tr.a1.x', 2], ['tr.a1.y', 1]]))

    await replaceJourneyMedia(db, goal.id, [{ nodeId: 'tr.a1.y', kind: 'sentence', chunkId: chunk('Ev büyük.'), phrase: 'ev', rank: 0 }])
    expect(await listJourneyMedia(db, goal.id, 'tr.a1.x')).toEqual([])
    expect(await journeyClipCounts(db, goal.id)).toEqual(new Map())
  })

  it('a pick whose source went away while matching ran is left out, not an error', async () => {
    const { db, userId, goal, source, chunk } = await world()
    const gone = chunk('Ev büyük.')
    await deleteSource(db, userId, source.id)
    await replaceJourneyMedia(db, goal.id, [{ nodeId: 'tr.a1.x', kind: 'clip', chunkId: gone, phrase: 'ev', rank: 0 }])
    expect(await listJourneyMedia(db, goal.id)).toEqual([])
  })

  it('removing a source drops its picks at once', async () => {
    const { db, userId, goal, source, chunk } = await world()
    await replaceJourneyMedia(db, goal.id, [{ nodeId: 'tr.a1.x', kind: 'clip', chunkId: chunk('Ev büyük.'), phrase: 'ev', rank: 0 }])
    await deleteSource(db, userId, source.id)
    expect(await listJourneyMedia(db, goal.id, 'tr.a1.x')).toEqual([])
  })
})
