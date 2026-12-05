import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { Graph } from '@allemni/core'
import { closeDb, openDb, type Db } from '../client'
import { createGoal } from './goals'
import { importGraph } from './graphs'
import {
  chunksMissingEmbedding,
  createSource,
  deleteSource,
  insertChunks,
  listSources,
  setEmbeddings,
  setSourceStatus,
  textSearch,
  vectorSearch,
} from './library'
import { createUser } from './users'

const MIGRATIONS = fileURLToPath(new URL('../../migrations', import.meta.url))
const graph: Graph = { subject: 'turkish', targetLanguage: 'tr', version: 1, levels: ['A1', 'A2'], nodes: [] }
const learner = { displayName: 'Mahmoud', uiLocale: 'en', explanationLocale: 'ar', timeZone: 'Europe/Istanbul' }

/** A unit vector along axis `i` of the 384-dimension embedding space. */
const axis = (i: number) => Array.from({ length: 384 }, (_, j) => (j === i ? 1 : 0))

async function setup(): Promise<{ db: Db; user: string; plan: string; otherPlan: string }> {
  const db = await openDb({})
  const { graphId } = await importGraph(db, graph, 'approved')
  const user = (await createUser(db, learner)).id
  const plan = (await createGoal(db, { userId: user, graphId, targetLevel: 'A2' })).id
  const otherPlan = (await createGoal(db, { userId: user, graphId, targetLevel: 'B1' })).id
  return { db, user, plan, otherPlan }
}

async function readySource(db: Db, a: { userId: string; goalId: string | null; kind: 'file' | 'tatoeba'; title: string; texts: string[] }) {
  const source = await createSource(db, { userId: a.userId, goalId: a.goalId, kind: a.kind, title: a.title, language: 'tr' })
  await insertChunks(db, source.id, a.texts.map((text, ord) => ({ ord, text, norm: text.toLowerCase(), meta: {} })))
  await setSourceStatus(db, source.id, { status: 'ready', items: a.texts.length })
  return source
}

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('library repo', { timeout: 30_000 }, () => {
  it('vectorSearch ranks the nearer embedding first', async () => {
    const { db, user, plan } = await setup()
    const source = await readySource(db, { userId: user, goalId: plan, kind: 'file', title: 'notes.txt', texts: ['near', 'far'] })
    const pending = await chunksMissingEmbedding(db, 10)
    expect(pending.map((c) => c.text).sort()).toEqual(['far', 'near'])
    await setEmbeddings(db, pending.map((c) => ({ id: c.id, vector: c.text === 'near' ? axis(0) : axis(1) })))
    expect(await chunksMissingEmbedding(db, 10)).toEqual([])

    const hits = await vectorSearch(db, { userId: user, scope: { goalId: plan, language: 'tr' }, vector: axis(0), limit: 5 })
    expect(hits.map((h) => h.text)).toEqual(['near', 'far'])
    expect(hits[0]).toMatchObject({ sourceId: source.id, meta: {} })
    const [first, second] = hits
    expect(first?.rank ?? 0).toBeGreaterThan(second?.rank ?? 0)
    expect((await listSources(db, user, { goalId: plan, language: 'tr' }))[0]).toMatchObject({ embedded: 2, items: 2 })
  })

  it('free corpora are never queued for embedding', async () => {
    const { db, user } = await setup()
    await readySource(db, { userId: user, goalId: null, kind: 'tatoeba', title: 'Tatoeba', texts: ['Evde kimse yok.'] })
    expect(await chunksMissingEmbedding(db, 10)).toEqual([])
  })

  it('deleteSource removes its chunks and leaves other sources alone', async () => {
    const { db, user, plan } = await setup()
    const scope = { goalId: plan, language: 'tr' }
    const gone = await readySource(db, { userId: user, goalId: plan, kind: 'file', title: 'a.txt', texts: ['evde kimse yok'] })
    await readySource(db, { userId: user, goalId: null, kind: 'tatoeba', title: 'Tatoeba', texts: ['evler büyük'] })

    expect(await deleteSource(db, user, gone.id)).toBe(true)
    expect(await deleteSource(db, user, gone.id)).toBe(false)
    expect((await textSearch(db, { userId: user, scope, tsquery: 'ev:*', limit: 10 })).map((h) => h.text)).toEqual(['evler büyük'])
    expect((await db.$client.query('select 1 from library_chunks where source_id = $1', [gone.id])).rows).toEqual([])
  })

  it("textSearch covers the active plan and shared sources of its language, not another plan's", async () => {
    const { db, user, plan, otherPlan } = await setup()
    await readySource(db, { userId: user, goalId: plan, kind: 'file', title: 'mine.txt', texts: ['evde kimse yok'] })
    await readySource(db, { userId: user, goalId: otherPlan, kind: 'file', title: 'theirs.txt', texts: ['evde kedi var'] })
    await readySource(db, { userId: user, goalId: null, kind: 'tatoeba', title: 'Tatoeba', texts: ['evler büyük'] })
    const german = await createSource(db, { userId: user, goalId: null, kind: 'tatoeba', title: 'Tatoeba de', language: 'de' })
    await insertChunks(db, german.id, [{ ord: 0, text: 'ev', norm: 'ev', meta: {} }])
    await setSourceStatus(db, german.id, { status: 'ready', items: 1 })

    const scope = { goalId: plan, language: 'tr' }
    const hits = await textSearch(db, { userId: user, scope, tsquery: 'ev:*', limit: 10 })
    expect(hits.map((h) => h.text).sort()).toEqual(['evde kimse yok', 'evler büyük'])
    const onlyFiles = await textSearch(db, { userId: user, scope, tsquery: 'ev:*', kinds: ['file'], limit: 10 })
    expect(onlyFiles.map((h) => h.text)).toEqual(['evde kimse yok'])
    expect((await listSources(db, user, scope)).map((s) => s.title).sort()).toEqual(['Tatoeba', 'mine.txt'])
  })

  it('a source still importing is not searchable', async () => {
    const { db, user, plan } = await setup()
    const source = await createSource(db, { userId: user, goalId: plan, kind: 'file', title: 'big.pdf', language: 'tr' })
    await insertChunks(db, source.id, [{ ord: 0, text: 'evde', norm: 'evde', meta: { page: 1 } }])
    expect(await textSearch(db, { userId: user, scope: { goalId: plan, language: 'tr' }, tsquery: 'ev:*', limit: 10 })).toEqual([])
    expect(await setSourceStatus(db, source.id, { status: 'failed', error: 'cancelled' })).toMatchObject({ status: 'failed', error: 'cancelled' })
  })

  it('insertChunks writes batches larger than one transaction', async () => {
    const { db, user, plan } = await setup()
    const source = await createSource(db, { userId: user, goalId: plan, kind: 'file', title: 'long.txt', language: 'tr' })
    await insertChunks(db, source.id, Array.from({ length: 2_500 }, (_, ord) => ({ ord, text: `satır ${ord}`, norm: `satır ${ord}`, meta: {} })))
    const { rows } = await db.$client.query<{ n: number }>('select count(*)::int as n from library_chunks where source_id = $1', [source.id])
    expect(rows).toEqual([{ n: 2_500 }])
  })

  it("migrating a Plan-5 database backfills each summary's plan with the active plan", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'allemni-library-'))
    try {
      const plan5 = join(dir, 'plan5-migrations')
      cpSync(MIGRATIONS, plan5, { recursive: true })
      const journalPath = join(plan5, 'meta', '_journal.json')
      const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { tag: string }[] }
      writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.tag < '0005') }))

      const dataDir = join(dir, 'data')
      const old = await openDb({ dataDir, migrationsFolder: plan5 })
      // Raw SQL: today's importGraph names graph columns the older table does not have yet.
      const { rows: [graphRow] } = await old.$client.query<{ id: string }>(`insert into graphs (subject, target_language, version, levels, status) values ('turkish', 'tr', 1, '{A1,A2}', 'approved') returning id`)
      const graphId = graphRow?.id ?? ''
      // Raw SQL: today's createUser and createGoal name columns the Plan-5 tables do not have yet.
      const insertUser = `insert into users (display_name, ui_locale, explanation_locale, time_zone) values ($1, $2, $3, $4) returning id`
      const { rows: users } = await old.$client.query<{ id: string }>(insertUser, [learner.displayName, learner.uiLocale, learner.explanationLocale, learner.timeZone])
      const user = users[0]?.id
      if (user === undefined) throw new Error('no user')
      const { rows: goals } = await old.$client.query<{ id: string }>(`insert into goals (user_id, graph_id, target_level) values ($1, $2, 'A2') returning id`, [user, graphId])
      const active = goals[0]?.id
      await old.$client.query('update users set active_goal_id = $1 where id = $2', [active, user])
      const insertSummary = `insert into session_summaries (user_id, kind, session_day, summary, at) values ($1, 'talk', '2026-11-11', '{}', now())`
      await old.$client.query(insertSummary, [user])
      await closeDb(old)

      const db = await openDb({ dataDir })
      const { rows } = await db.$client.query<{ goal_id: string | null }>('select goal_id from session_summaries')
      expect(rows).toEqual([{ goal_id: active }])
      await closeDb(db)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
