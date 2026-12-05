import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Graph, localDayKey } from '@allemni/core'
import seed from '@allemni/core/seed/tr-cefr.v1.json'
import { closeDb, createCard, type Db, openDb, recordEvidence, upsertProfile } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createContext } from './context'
import { createApi } from './index'
import { cardFaces } from './practice'

/**
 * Review Focus 1 (Plan 20): plans made before plans had kinds read exactly as they did. The snapshot file was
 * recorded by this test on the code before Plan 20 (`vitest -u`), on the same database made by migration 0013.
 */

const MIGRATIONS = fileURLToPath(new URL('../../../../../packages/db/migrations', import.meta.url))
const NOW = new Date('2026-11-12T09:00:00Z')
const DAY_MS = 86_400_000
const TZ = 'Europe/Istanbul'
const GOAL_A2 = '00000000-0000-4000-8000-00000000a002'
const GOAL_B1 = '00000000-0000-4000-8000-00000000b001'
const graph = seed as Graph

/** The fields Plans 20 and 14 add; everything else must be what it was. */
const NEW_PLAN_FIELDS = ['kind', 'topic', 'code', 'origin', 'ladder', 'days'] as const

/** A data dir at migration 0013 with the demo learner: two Turkish plans on the seed, some mastered A1 topics, cards. */
async function databaseAt0013(root: string): Promise<string> {
  const upTo13 = join(root, 'migrations')
  await cp(MIGRATIONS, upTo13, { recursive: true })
  const journalPath = join(upTo13, 'meta', '_journal.json')
  const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: { idx: number; tag: string }[] }
  journal.entries = journal.entries.filter((e) => e.idx <= 13)
  await writeFile(journalPath, JSON.stringify(journal))
  const dataDir = join(root, 'pg')
  const db = await openDb({ dataDir, migrationsFolder: upTo13 })
  // Raw SQL: today's createUser names columns (week_start, 0015) a 0013 table does not have.
  const { rows: [userRow] } = await db.$client.query<{ id: string }>(
    `insert into users (display_name, ui_locale, explanation_locale, time_zone) values ('Mahmoud', 'en', 'ar', $1) returning id`, [TZ])
  const user = { id: userRow?.id ?? '' }
  await upsertProfile(db, { userId: user.id, knownLanguages: [], context: {}, languagePrefs: { mode: 'separate' } })
  // Raw SQL for the tables migration 0014 widens: today's repos name columns a 0013 table does not have.
  const q = (text: string, params: unknown[] = []) => db.$client.query(text, params)
  await q(`insert into graphs (subject, target_language, version, levels, status) values ('turkish', 'tr', 1, $1::text[], 'draft')`, [graph.levels])
  await q(`insert into graph_nodes (graph_id, node_id, position, data)
    select g.id, e->>'id', (t.ord - 1)::int, e from graphs g, jsonb_array_elements($1::jsonb) with ordinality as t(e, ord)`, [JSON.stringify(graph.nodes)])
  await q(`insert into goals (id, user_id, graph_id, target_level, minutes_per_day, start_mode, start_level, native_language, interests, created_at)
    select $1::uuid, $2::uuid, g.id, 'B1', 30, 'known', 'A1', 'ar', '{food,travel}'::text[], $3::timestamptz from graphs g`,
  [GOAL_B1, user.id, new Date(NOW.getTime() - 9 * DAY_MS).toISOString()])
  await q(`insert into goals (id, user_id, graph_id, target_level, minutes_per_day, created_at) select $1::uuid, $2::uuid, g.id, 'A2', 20, $3::timestamptz from graphs g`,
    [GOAL_A2, user.id, new Date(NOW.getTime() - 10 * DAY_MS).toISOString()])
  await q(`update users set active_goal_id = $1::uuid`, [GOAL_A2])
  const a1 = graph.nodes.filter((n) => n.level === 'A1')
  for (const [i, node] of a1.slice(0, 12).entries()) {
    for (const days of [8, 5]) {
      const at = new Date(NOW.getTime() - (days + (i % 3)) * DAY_MS)
      await recordEvidence(db, {
        id: `00000000-0000-4000-8000-${String(i * 10 + days).padStart(12, '0')}`, userId: user.id, nodeId: node.id,
        source: node.knowledgeType === 'skill' ? 'task' : 'review', correct: true, checked: true, sessionDay: localDayKey(at, TZ), at,
      })
    }
    // One card at a time, a minute apart, so which cards are due first never depends on random ids.
    for (const [j, face] of cardFaces(node).entries()) {
      await createCard(db, { userId: user.id, nodeId: node.id, ...face, now: new Date(NOW.getTime() - 8 * DAY_MS + (i * 10 + j) * 60_000) })
    }
  }
  await closeDb(db)
  return dataDir
}

/** Every uuid becomes its order of first appearance, so ids made at random compare equal. */
function stableIds(value: unknown): unknown {
  const seen = new Map<string, string>()
  return JSON.parse(JSON.stringify(value), (_key, v: unknown) => {
    if (typeof v !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) return v
    if (!seen.has(v)) seen.set(v, `id-${seen.size}`)
    return seen.get(v)
  })
}

const withoutNew = <T extends object>(plan: T) => Object.fromEntries(Object.entries(plan).filter(([k]) => !(NEW_PLAN_FIELDS as readonly string[]).includes(k)))

describe('plans made before Plan 20', { timeout: 120_000 }, () => {
  it('read exactly as before after migration 0014: plans, roadmap, progress and a session', async () => {
    const root = await mkdtemp(join(tmpdir(), 'allemni-seed-plans-'))
    try {
      const dataDir = await databaseAt0013(root)
      const db: Db = await openDb({ dataDir, migrationsFolder: MIGRATIONS })
      const ctx = await createContext({ db, clock: () => NOW })
      const api = createApi(ctx)
      const read = async () => ({
        plans: await api.listPlans({ includeArchived: true }),
        roadmap: await api.getRoadmap(),
        progress: await api.getProgress(),
        session: await api.startSession(),
      })
      const first = await read()
      await api.setActivePlan({ id: GOAL_B1 })
      const second = await read()
      await closeDb(db)

      // Plan 14: plans now come in creation order (oldest first). The snapshot keeps the old newest-first order, which here is id order descending.
      expect(first.plans.map((p) => p.id)).toEqual([GOAL_A2, GOAL_B1])
      const strip = (r: typeof first) => ({ ...r, plans: [...r.plans].sort((a, b) => b.id.localeCompare(a.id)).map(withoutNew) })
      await expect(JSON.stringify(stableIds({ a2: strip(first), b1: strip(second) }), null, 2) + '\n').toMatchFileSnapshot('./__snapshots__/seed-plans.json')

      if ('kind' in (first.plans[0] ?? {})) {
        for (const plan of [...first.plans, ...second.plans]) {
          expect(plan).toMatchObject({ kind: 'language', origin: 'seed', code: 'TR', topic: null, language: 'tr' })
          const ladder = (plan as unknown as { ladder: { level: string; state: string }[] }).ladder
          expect(ladder.find((r) => r.state === 'now')?.level).toBe(plan.progress.currentLevel)
        }
      }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
