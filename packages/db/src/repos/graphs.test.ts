import { createHash } from 'node:crypto'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'
import type { Graph } from '@allemni/core'
import seed from '@allemni/core/seed/tr-cefr.v1.json'
import { closeDb, openDb } from '../client'
import type { GraphMeta } from '../schema'
import { createGoal, listGoals } from './goals'
import { appendNodes, deleteGraphIfUnused, findGraph, graphMeta, importGraph, isPlanSourceUrl, loadGraph } from './graphs'
import { createDraft } from './plan-drafts'
import { createUser } from './users'

const count = async (db: Awaited<ReturnType<typeof openDb>>, table: string): Promise<number> => {
  const res = await db.execute(sql.raw(`select count(*)::int as n from ${table}`))
  return (res.rows[0] as { n: number }).n
}

const node = (id: string, prerequisites: string[]) => ({
  id, level: 'A1', type: 'grammar' as const, knowledgeType: 'concept' as const,
  title: { en: id }, description: {}, examples: [], items: [], prerequisites,
  canDoRefs: [], tasks: [], sources: [], verified: true,
})

const MIGRATIONS = fileURLToPath(new URL('../../migrations', import.meta.url))
const learner = { displayName: 'Mahmoud', uiLocale: 'en', explanationLocale: 'ar', timeZone: 'Europe/Istanbul' }
const meta = (written: string[]): GraphMeta => ({ kind: 'language', topic: null, code: 'DE', written, sources: [], critic: [], reference: null })
const deNode = (id: string, level: string, prerequisites: string[] = []) => ({ ...node(id, prerequisites), level, verified: false, support: 'cited' as const })
const german: Graph = {
  subject: 'gen-1', targetLanguage: 'de', version: 1, levels: ['A1', 'A2', 'B1'],
  nodes: [deNode('de.a1.grammar.articles', 'A1'), deNode('de.a1.vocab_set.greetings', 'A1', ['de.a1.grammar.articles'])],
}

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('graphs repo', { timeout: 30_000 }, () => {
  it('importGraph rejects cyclic graph and writes nothing', async () => {
    const db = await openDb({})
    const cyclic: Graph = {
      subject: 'turkish', targetLanguage: 'tr', version: 1, levels: ['A1'],
      nodes: [node('tr.a1.grammar.a', ['tr.a1.grammar.b']), node('tr.a1.grammar.b', ['tr.a1.grammar.a'])],
    }
    await expect(importGraph(db, cyclic, 'draft')).rejects.toThrow(/cycle/)
    expect(await count(db, 'graphs')).toBe(0)
    expect(await count(db, 'graph_nodes')).toBe(0)
  })

  it('importGraph + loadGraph round-trips the seed', async () => {
    const db = await openDb({})
    const graph = seed as Graph
    const { graphId } = await importGraph(db, graph, 'approved')
    const loaded = await loadGraph(db, graphId)
    expect(loaded.nodes).toHaveLength(graph.nodes.length)
    expect(loaded).toEqual(graph)
  })

  it('importGraph rejects duplicate id and dangling prereq, naming both, and writes nothing', async () => {
    const db = await openDb({})
    const bad: Graph = {
      subject: 'turkish', targetLanguage: 'tr', version: 1, levels: ['A1'],
      nodes: [node('tr.a1.grammar.a', ['tr.a1.grammar.gone']), node('tr.a1.grammar.a', [])],
    }
    await expect(importGraph(db, bad, 'draft')).rejects.toThrow(/duplicate[\s\S]*tr\.a1\.grammar\.gone|tr\.a1\.grammar\.gone[\s\S]*duplicate/)
    expect(await count(db, 'graphs')).toBe(0)
    expect(await count(db, 'graph_nodes')).toBe(0)
  })

  it('re-importing the same subject and version is rejected and leaves the first intact', async () => {
    const db = await openDb({})
    const graph: Graph = { subject: 'turkish', targetLanguage: 'tr', version: 1, levels: ['A1'], nodes: [node('tr.a1.grammar.a', [])] }
    await importGraph(db, graph, 'approved')
    await expect(importGraph(db, { ...graph, nodes: [...graph.nodes, node('tr.a1.grammar.b', [])] }, 'draft'))
      .rejects.toThrow(/turkish v1 already exists/)
    expect(await count(db, 'graphs')).toBe(1)
    expect(await count(db, 'graph_nodes')).toBe(1)
  })

  it('findGraph returns null then id after importGraph', async () => {
    const db = await openDb({})
    const graph: Graph = { subject: 'turkish', targetLanguage: 'tr', version: 1, levels: ['A1'], nodes: [node('tr.a1.grammar.a', [])] }
    expect(await findGraph(db, 'turkish', 1)).toBeNull()

    const { graphId } = await importGraph(db, graph, 'approved')

    expect(await findGraph(db, 'turkish', 1)).toEqual({ graphId })
    expect(await findGraph(db, 'turkish', 2)).toBeNull()
  })

  it('0014 applies on a database made by 0013 with the seed and two plans: nothing in them changes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'allemni-db-0014-'))
    try {
      const upTo13 = join(root, 'migrations')
      await cp(MIGRATIONS, upTo13, { recursive: true })
      const journalPath = join(upTo13, 'meta', '_journal.json')
      const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: { idx: number; tag: string }[] }
      expect(journal.entries.some((e) => e.tag === '0014_ai_plans')).toBe(true)
      journal.entries = journal.entries.filter((e) => e.idx <= 13)
      await writeFile(journalPath, JSON.stringify(journal))

      const dataDir = join(root, 'pg')
      const old = await openDb({ dataDir, migrationsFolder: upTo13 })
      await old.execute(sql`insert into users (display_name, ui_locale, explanation_locale, time_zone) values ('Mahmoud', 'ar', 'ar', 'Europe/Istanbul')`)
      await old.execute(sql`insert into graphs (subject, target_language, version, levels, status) values ('turkish', 'tr', 1, ${'{' + (seed as Graph).levels.join(',') + '}'}::text[], 'draft')`)
      await old.execute(sql`insert into graph_nodes (graph_id, node_id, position, data)
        select g.id, e->>'id', (t.ord - 1)::int, e from graphs g, jsonb_array_elements(${JSON.stringify(seed.nodes)}::jsonb) with ordinality as t(e, ord)`)
      await old.execute(sql`insert into goals (user_id, graph_id, target_level, start_mode, start_level)
        select u.id, g.id, l, 'known', 'A1' from users u, graphs g, unnest(array['A2', 'B1']) as l`)
      const nodesHash = async (db: typeof old) => createHash('sha256')
        .update(JSON.stringify((await db.execute(sql`select node_id, position, data from graph_nodes order by position`)).rows)).digest('hex')
      const before = await nodesHash(old)
      const goalsBefore = (await old.execute(sql`select * from goals order by target_level`)).rows
      await closeDb(old)

      const db = await openDb({ dataDir, migrationsFolder: MIGRATIONS })
      const [user] = await db.execute<{ id: string }>(sql`select id from users`).then((r) => r.rows)
      const goals = await listGoals(db, (user as { id: string }).id)
      expect(goals).toHaveLength(2)
      expect(goals.every((g) => g.kind === 'language' && g.topic === null)).toBe(true)
      const goalsAfter = (await db.execute(sql`select * from goals order by target_level`)).rows
      const withoutNew = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).filter(([k]) => !['kind', 'topic', 'days', 'position'].includes(k)))
      expect(goalsAfter.map(withoutNew)).toEqual(goalsBefore)

      const [graph] = (await db.execute<{ id: string; origin: string; owner_id: string | null; meta: unknown }>(sql`select id, origin, owner_id, meta from graphs`)).rows
      expect(graph).toMatchObject({ origin: 'seed', owner_id: null, meta: null })
      expect(await count(db, 'graph_nodes')).toBe(seed.nodes.length)
      expect(await nodesHash(db)).toBe(before)
      expect(await loadGraph(db, (graph as { id: string }).id)).toEqual(seed)
      expect(await count(db, 'plan_drafts')).toBe(0)
      await closeDb(db)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('importGraph stores where a generated graph came from; graphMeta reads its meta', async () => {
    const db = await openDb({})
    const user = (await createUser(db, learner)).id
    const { graphId } = await importGraph(db, german, 'draft', { origin: 'generated', ownerId: user, meta: meta(['A1']) })
    expect(await graphMeta(db, graphId)).toEqual({ origin: 'generated', ownerId: user, meta: meta(['A1']) })
    expect(await loadGraph(db, graphId)).toEqual(german)
    const plain = await importGraph(db, { ...german, subject: 'other' }, 'draft')
    expect(await graphMeta(db, plain.graphId)).toEqual({ origin: 'seed', ownerId: null, meta: null })
    expect(await graphMeta(db, '00000000-0000-4000-8000-000000000000')).toBeNull()
  })

  it('isPlanSourceUrl is true only for a source URL a generated graph stores', async () => {
    const db = await openDb({})
    const url = 'https://go.dev/ref/spec'
    const sources = [{ id: 's1', title: 'The Go spec', publisher: null, url, kind: 'docs' as const, checked: false }]
    await importGraph(db, german, 'draft', { origin: 'generated', ownerId: null, meta: { ...meta(['A1']), sources } })
    expect(await isPlanSourceUrl(db, url)).toBe(true)
    expect(await isPlanSourceUrl(db, 'https://go.dev/ref/spec?x=1')).toBe(false)
    expect(await isPlanSourceUrl(db, 'https://evil.example/')).toBe(false)
    expect(await isPlanSourceUrl(db, "' or 1=1 --")).toBe(false)
  })

  it('appendNodes adds a rung after the last node and grows the meta', async () => {
    const db = await openDb({})
    const { graphId } = await importGraph(db, german, 'draft', { origin: 'generated', ownerId: null, meta: meta(['A1']) })
    await appendNodes(db, graphId, [deNode('de.a2.grammar.dative', 'A2', ['de.a1.grammar.articles'])], meta(['A1', 'A2']))
    const graph = await loadGraph(db, graphId)
    expect(graph.nodes.map((n) => n.id)).toEqual(['de.a1.grammar.articles', 'de.a1.vocab_set.greetings', 'de.a2.grammar.dative'])
    const positions = (await db.execute<{ position: number }>(sql`select position from graph_nodes order by position`)).rows.map((r) => r.position)
    expect(positions).toEqual([0, 1, 2])
    expect((await graphMeta(db, graphId))?.meta?.written).toEqual(['A1', 'A2'])
  })

  it('appendNodes refuses a node whose prerequisite is unknown, or an id already there, and leaves the graph unchanged', async () => {
    const db = await openDb({})
    const { graphId } = await importGraph(db, german, 'draft', { origin: 'generated', ownerId: null, meta: meta(['A1']) })
    await expect(appendNodes(db, graphId, [deNode('de.a2.grammar.dative', 'A2', ['de.a1.grammar.gone'])], meta(['A1', 'A2'])))
      .rejects.toThrow(/de\.a1\.grammar\.gone/)
    await expect(appendNodes(db, graphId, [deNode('de.a1.grammar.articles', 'A1')], meta(['A1', 'A2']))).rejects.toThrow(/duplicate/)
    expect(await loadGraph(db, graphId)).toEqual(german)
    expect((await graphMeta(db, graphId))?.meta?.written).toEqual(['A1'])
  })

  it('deleteGraphIfUnused never deletes the seed, a graph a plan uses or one a draft points to', async () => {
    const db = await openDb({})
    const user = (await createUser(db, learner)).id
    const seedId = (await importGraph(db, seed as Graph, 'draft')).graphId
    const used = (await importGraph(db, { ...german, subject: 'gen-used' }, 'draft', { origin: 'generated', ownerId: user, meta: meta(['A1']) })).graphId
    const drafted = (await importGraph(db, { ...german, subject: 'gen-drafted' }, 'draft', { origin: 'generated', ownerId: user, meta: meta(['A1']) })).graphId
    const unused = (await importGraph(db, { ...german, subject: 'gen-unused' }, 'draft', { origin: 'generated', ownerId: user, meta: meta(['A1']) })).graphId
    await createGoal(db, { userId: user, graphId: used, targetLevel: 'B1' })
    await createDraft(db, {
      userId: user, input: { kind: 'language', language: 'de' }, levels: ['A1', 'A2'], status: 'ready',
      steps: [{ id: 'sources', status: 'done' }], graphId: drafted, updatedAt: new Date(),
    })

    expect(await deleteGraphIfUnused(db, seedId)).toBe(false)
    expect(await deleteGraphIfUnused(db, used)).toBe(false)
    expect(await deleteGraphIfUnused(db, drafted)).toBe(false)
    expect(await deleteGraphIfUnused(db, unused)).toBe(true)
    expect(await graphMeta(db, unused)).toBeNull()
    expect(await count(db, 'graphs')).toBe(3)
    expect((await loadGraph(db, seedId)).nodes).toHaveLength(seed.nodes.length)
  })
})
