import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { eq, sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { Graph } from '@allemni/core'
import { closeDb, openDb, type Db } from '../client'
import { guruSkills } from '../schema'
import { createGoal, listGoals } from './goals'
import { importGraph } from './graphs'
import {
  backfillGoalGurus, countGoalsByGuru, deleteGuruRow, findPreset, getGuru, type GuruInput, insertGuru, listGurus, moveGoals, setGoalGuru, updateGuruRow,
} from './gurus'
import { createUser } from './users'

/** The value, or a failed test when it is missing. */
function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('missing')
  return v
}

const MIGRATIONS = fileURLToPath(new URL('../../migrations', import.meta.url))
const graph: Graph = { subject: 'turkish', targetLanguage: 'tr', version: 1, levels: ['A1', 'A2'], nodes: [] }
const learner = { displayName: 'Mahmoud', uiLocale: 'en', explanationLocale: 'ar', timeZone: 'Europe/Istanbul' }

const preset = (presetId: string, over: Partial<GuruInput> = {}): GuruInput => ({
  userId: null, origin: 'preset', presetId, presetVersion: 1, name: must(presetId[0]).toUpperCase() + presetId.slice(1), face: must(presetId[0]).toUpperCase(),
  color: 'a', role: 'Teacher', blurb: '', personality: 'Warm.', speaks: ['tr'], explainsIn: ['en'], correctionStyle: 'gentle', ...over,
})
const own = (userId: string, name: string, over: Partial<GuruInput> = {}): GuruInput => ({
  userId, origin: 'user', presetId: null, presetVersion: null, name, face: must(name[0]), color: 'b', role: 'Neighbour', speaks: ['tr'], ...over,
})
const CEFR = [{ skillId: 'cefr-method', kind: 'method' as const }, { skillId: 'role-play', kind: 'helper' as const }]

async function setup(): Promise<{ db: Db; graphId: string; user: string; other: string }> {
  const db = await openDb({})
  const { graphId } = await importGraph(db, graph, 'approved')
  const user = (await createUser(db, learner)).id
  const other = (await createUser(db, { ...learner, displayName: 'Other' })).id
  return { db, graphId, user, other }
}

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('gurus repo', { timeout: 60_000 }, () => {
  it('0013 applies on a database made by 0012 with plans in it: the plans get no Guru', async () => {
    const root = await mkdtemp(join(tmpdir(), 'allemni-db-0013-'))
    try {
      const upTo12 = join(root, 'migrations')
      await cp(MIGRATIONS, upTo12, { recursive: true })
      const journalPath = join(upTo12, 'meta', '_journal.json')
      const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: { idx: number; tag: string }[] }
      expect(journal.entries.some((e) => e.tag === '0013_gurus')).toBe(true)
      journal.entries = journal.entries.filter((e) => e.idx <= 12)
      await writeFile(journalPath, JSON.stringify(journal))

      const dataDir = join(root, 'pg')
      const old = await openDb({ dataDir, migrationsFolder: upTo12 })
      await old.execute(sql`insert into users (display_name, ui_locale, explanation_locale, time_zone) values ('Mahmoud', 'ar', 'ar', 'Europe/Istanbul')`)
      await old.execute(sql`insert into graphs (subject, target_language, version, levels, status) values ('turkish', 'tr', 1, '{A1,A2}', 'draft')`)
      await old.execute(sql`insert into goals (user_id, graph_id, target_level)
        select u.id, g.id, l from users u, graphs g, unnest(array['A2', 'B1']) as l`)
      await closeDb(old)

      const db = await openDb({ dataDir, migrationsFolder: MIGRATIONS })
      const [user] = await db.execute<{ id: string }>(sql`select id from users`).then((r) => r.rows)
      const goals = await listGoals(db, must(user).id)
      expect(goals).toHaveLength(2)
      expect(goals.every((g) => g.guruId === null)).toBe(true)
      expect(await listGurus(db, must(user).id)).toEqual([])
      await closeDb(db)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('inserts with skills in order; lists presets first in the given order, then the learner’s newest first', async () => {
    const { db, user, other } = await setup()
    await insertGuru(db, preset('deniz', { speaks: ['en'] }), [{ skillId: 'project-method', kind: 'method' }])
    const ahmet = await insertGuru(db, preset('ahmet'), CEFR)
    const nermin = await insertGuru(db, own(user, 'Nermin', { createdAt: new Date('2026-11-01T00:00:00Z') }), CEFR)
    const zeki = await insertGuru(db, own(user, 'Zeki', { createdAt: new Date('2026-11-02T00:00:00Z') }), CEFR)
    await insertGuru(db, own(other, 'Theirs'), CEFR)

    expect(ahmet).toMatchObject({ origin: 'preset', presetId: 'ahmet', voiceProvider: null, voiceId: null, explainsIn: ['en'], correctionStyle: 'gentle' })
    expect(ahmet.skills.map((s) => [s.skillId, s.kind, s.position])).toEqual([['cefr-method', 'method', 0], ['role-play', 'helper', 1]])
    expect(nermin).toMatchObject({ explainsIn: [], personality: '', blurb: '', correctionStyle: 'gentle' })

    const list = await listGurus(db, user, ['ahmet', 'deniz'])
    expect(list.map((g) => g.name)).toEqual(['Ahmet', 'Deniz', 'Zeki', 'Nermin'])
    expect(list[0]?.skills).toHaveLength(2)

    expect(await getGuru(db, user, ahmet.id)).toMatchObject({ name: 'Ahmet' })
    expect(await getGuru(db, user, zeki.id)).toMatchObject({ name: 'Zeki' })
    expect(await getGuru(db, other, zeki.id)).toBeNull()
    expect(await findPreset(db, 'ahmet')).toMatchObject({ id: ahmet.id })
    expect(await findPreset(db, 'kerem')).toBeNull()
  })

  it('refuses a second ahmet preset but allows a copy of him', async () => {
    const { db, user } = await setup()
    await insertGuru(db, preset('ahmet'), CEFR)
    await expect(insertGuru(db, preset('ahmet'), CEFR)).rejects.toThrow()
    const copy = await insertGuru(db, { ...preset('ahmet'), userId: user, origin: 'copy' }, CEFR)
    expect(copy).toMatchObject({ origin: 'copy', presetId: 'ahmet', presetVersion: 1 })
    // A copy is no preset: findPreset still finds the one preset.
    expect((await findPreset(db, 'ahmet'))?.origin).toBe('preset')
  })

  it('updateGuruRow changes fields, replaces skills when given and bumps updatedAt; only the user’s or a preset', async () => {
    const { db, user, other } = await setup()
    const ahmet = await insertGuru(db, preset('ahmet', { updatedAt: new Date('2026-01-01T00:00:00Z') }), CEFR)
    const mine = await insertGuru(db, own(user, 'Nermin'), CEFR)

    const voiced = await updateGuruRow(db, user, ahmet.id, { voiceProvider: 'google', voiceId: 'tr-TR-Wavenet-B' })
    expect(voiced).toMatchObject({ voiceProvider: 'google', voiceId: 'tr-TR-Wavenet-B', personality: 'Warm.' })
    expect(voiced?.skills).toHaveLength(2)
    expect(must(voiced).updatedAt.getTime()).toBeGreaterThan(ahmet.updatedAt.getTime())

    const reskilled = await updateGuruRow(db, user, mine.id, { personality: 'Chatty.' }, [{ skillId: 'cefr-method', kind: 'method' }])
    expect(reskilled).toMatchObject({ personality: 'Chatty.' })
    expect(reskilled?.skills.map((s) => s.skillId)).toEqual(['cefr-method'])

    expect(await updateGuruRow(db, other, mine.id, { name: 'Stolen' })).toBeNull()
    // Null user: presets only.
    expect(await updateGuruRow(db, null, mine.id, { name: 'Nope' })).toBeNull()
    expect(await updateGuruRow(db, null, ahmet.id, { personality: 'v2' })).toMatchObject({ personality: 'v2' })
  })

  it('deleting a Guru sends its plans to no Guru and removes its skills; presets and others’ Gurus stay', async () => {
    const { db, graphId, user, other } = await setup()
    const ahmet = await insertGuru(db, preset('ahmet'), CEFR)
    const mine = await insertGuru(db, own(user, 'Nermin'), CEFR)
    const goal = await createGoal(db, { userId: user, graphId, targetLevel: 'A2', guruId: mine.id })
    expect(goal.guruId).toBe(mine.id)

    expect(await deleteGuruRow(db, user, ahmet.id)).toBe(false)
    expect(await deleteGuruRow(db, other, mine.id)).toBe(false)
    expect(await deleteGuruRow(db, user, mine.id)).toBe(true)

    expect((await listGoals(db, user))[0]?.guruId).toBeNull()
    expect(await db.select().from(guruSkills).where(eq(guruSkills.guruId, mine.id))).toEqual([])
    expect(await getGuru(db, user, ahmet.id)).not.toBeNull()
  })

  it('setGoalGuru, moveGoals and countGoalsByGuru work on one user’s plans, archived ones too', async () => {
    const { db, graphId, user, other } = await setup()
    const ahmet = await insertGuru(db, preset('ahmet'), CEFR)
    const copy = await insertGuru(db, { ...preset('ahmet'), userId: user, origin: 'copy' }, CEFR)
    const a = await createGoal(db, { userId: user, graphId, targetLevel: 'A2', guruId: ahmet.id })
    const b = await createGoal(db, { userId: user, graphId, targetLevel: 'B1', guruId: ahmet.id, archivedAt: new Date() })
    const c = await createGoal(db, { userId: user, graphId, targetLevel: 'A1' })
    const theirs = await createGoal(db, { userId: other, graphId, targetLevel: 'A2', guruId: ahmet.id })

    expect(await countGoalsByGuru(db, user)).toEqual(new Map([[ahmet.id, 2], [null, 1]]))
    expect(await moveGoals(db, user, ahmet.id, copy.id)).toBe(2)
    expect(await countGoalsByGuru(db, user)).toEqual(new Map([[copy.id, 2], [null, 1]]))
    expect((await listGoals(db, other))[0]?.guruId).toBe(ahmet.id)

    expect(await setGoalGuru(db, user, c.id, copy.id)).toMatchObject({ id: c.id, guruId: copy.id })
    expect(await setGoalGuru(db, user, a.id, null)).toMatchObject({ id: a.id, guruId: null })
    expect(await setGoalGuru(db, other, b.id, null)).toBeNull()
    expect(theirs.guruId).toBe(ahmet.id)
  })

  it('backfillGoalGurus fills only plans with no Guru', async () => {
    const { db, graphId, user, other } = await setup()
    const ahmet = await insertGuru(db, preset('ahmet'), CEFR)
    const mine = await insertGuru(db, own(user, 'Nermin'), CEFR)
    await createGoal(db, { userId: user, graphId, targetLevel: 'A2' })
    await createGoal(db, { userId: user, graphId, targetLevel: 'B1', guruId: mine.id })
    await createGoal(db, { userId: other, graphId, targetLevel: 'A1' })

    expect(await backfillGoalGurus(db, ahmet.id)).toBe(2)
    expect((await listGoals(db, user)).map((g) => g.guruId).sort()).toEqual([ahmet.id, mine.id].sort())
    expect(await backfillGoalGurus(db, ahmet.id)).toBe(0)
  })
})
