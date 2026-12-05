import { randomUUID } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { sql } from 'drizzle-orm'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { Graph } from '@allemni/core'
import { closeDb, openDb, type Db } from '../client'
import { archiveGoal, createGoal, deleteGoal, getActiveGoal, listGoals, moveGoal, setActiveGoal, unarchiveGoal, updateGoal, updateGoalMinutes } from './goals'
import { importGraph } from './graphs'
import { createSource, insertChunks, listSources } from './library'
import { getDocs, putDoc } from './memory-docs'
import { addSummary, recentSummaries } from './summaries'
import { createUser } from './users'

const graph: Graph = { subject: 'turkish', targetLanguage: 'tr', version: 1, levels: ['A1', 'A2'], nodes: [] }
const learner = { displayName: 'Mahmoud', uiLocale: 'en', explanationLocale: 'ar', timeZone: 'Europe/Istanbul' }
const MIGRATIONS = fileURLToPath(new URL('../../migrations', import.meta.url))

async function setup(): Promise<{ db: Db; graphId: string; user: string; other: string }> {
  const db = await openDb({})
  const { graphId } = await importGraph(db, graph, 'approved')
  const user = (await createUser(db, learner)).id
  const other = (await createUser(db, { ...learner, displayName: 'Other' })).id
  return { db, graphId, user, other }
}

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('goals repo', { timeout: 30_000 }, () => {
  it('a new goal records how the plan started; defaults to a new start', async () => {
    const { db, graphId, user } = await setup()
    const known = await createGoal(db, { userId: user, graphId, targetLevel: 'A2', startMode: 'known', startLevel: 'A1' })
    const fresh = await createGoal(db, { userId: user, graphId, targetLevel: 'A1' })
    expect(known).toMatchObject({ startMode: 'known', startLevel: 'A1', archivedAt: null })
    expect(fresh).toMatchObject({ startMode: 'new', startLevel: null })
  })

  it('a goal is a language plan unless it says it is a topic plan', async () => {
    const { db, graphId, user } = await setup()
    expect(await createGoal(db, { userId: user, graphId, targetLevel: 'A1' })).toMatchObject({ kind: 'language', topic: null })
    expect(await createGoal(db, { userId: user, graphId, targetLevel: 'A1', kind: 'topic', topic: 'Backend engineering with Go' }))
      .toMatchObject({ kind: 'topic', topic: 'Backend engineering with Go' })
  })

  it('setActiveGoal picks the active goal; foreign or unknown goals are refused', async () => {
    const { db, graphId, user, other } = await setup()
    expect(await getActiveGoal(db, user)).toBeNull()
    const first = await createGoal(db, { userId: user, graphId, targetLevel: 'A1' })
    await createGoal(db, { userId: user, graphId, targetLevel: 'A2' })
    const theirs = await createGoal(db, { userId: other, graphId, targetLevel: 'A1' })

    expect(await setActiveGoal(db, user, first.id)).toMatchObject({ id: first.id })
    expect(await getActiveGoal(db, user)).toMatchObject({ id: first.id })
    expect(await setActiveGoal(db, user, theirs.id)).toBeNull()
    expect(await getActiveGoal(db, user)).toMatchObject({ id: first.id })
  })

  it("archiving the active goal hands active to the first remaining one in the learner's order, then to none", async () => {
    const { db, graphId, user } = await setup()
    const first = await createGoal(db, { userId: user, graphId, targetLevel: 'A1', createdAt: new Date('2026-11-01T10:00:00Z') })
    const newest = await createGoal(db, { userId: user, graphId, targetLevel: 'A2', createdAt: new Date('2026-11-03T10:00:00Z') })
    const last = await createGoal(db, { userId: user, graphId, targetLevel: 'A2', createdAt: new Date('2026-11-02T10:00:00Z') })
    await setActiveGoal(db, user, last.id)

    expect(await archiveGoal(db, user, last.id, new Date())).toBe(true)
    expect((await listGoals(db, user)).map((g) => g.id)).toEqual([first.id, newest.id])
    expect(await getActiveGoal(db, user)).toMatchObject({ id: first.id })
    expect(await setActiveGoal(db, user, last.id)).toBeNull()

    expect(await archiveGoal(db, user, first.id, new Date())).toBe(true)
    expect(await getActiveGoal(db, user)).toMatchObject({ id: newest.id })
    expect(await archiveGoal(db, user, newest.id, new Date())).toBe(true)
    expect(await getActiveGoal(db, user)).toBeNull()
    expect(await archiveGoal(db, user, newest.id, new Date())).toBe(false)
  })

  it("listGoals follows the learner's order, not creation time; a new goal goes last", async () => {
    const { db, graphId, user, other } = await setup()
    const a = await createGoal(db, { userId: user, graphId, targetLevel: 'A1', createdAt: new Date('2026-11-03T10:00:00Z') })
    const b = await createGoal(db, { userId: user, graphId, targetLevel: 'A1', createdAt: new Date('2026-11-01T10:00:00Z') })
    const theirs = await createGoal(db, { userId: other, graphId, targetLevel: 'A1' })
    const c = await createGoal(db, { userId: user, graphId, targetLevel: 'A1', createdAt: new Date('2026-11-02T10:00:00Z') })
    expect((await listGoals(db, user)).map((g) => [g.id, g.position])).toEqual([[a.id, 0], [b.id, 1], [c.id, 2]])
    expect(theirs.position).toBe(0)
    expect(a.days).toBe(127)
  })

  it('moveGoal swaps with the neighbour; false at either end, for an archived goal and for a foreign one', async () => {
    const { db, graphId, user, other } = await setup()
    const [a, b, c] = [
      await createGoal(db, { userId: user, graphId, targetLevel: 'A1' }),
      await createGoal(db, { userId: user, graphId, targetLevel: 'A1' }),
      await createGoal(db, { userId: user, graphId, targetLevel: 'A1' }),
    ].map((g) => g.id)
    const archived = (await createGoal(db, { userId: user, graphId, targetLevel: 'A1' })).id
    await archiveGoal(db, user, archived, new Date())
    const order = async () => (await listGoals(db, user)).map((g) => [g.id, g.position])

    expect(await moveGoal(db, user, b ?? '', 'up')).toBe(true)
    expect(await order()).toEqual([[b, 0], [a, 1], [c, 2]])
    expect(await moveGoal(db, user, b ?? '', 'up')).toBe(false)
    expect(await moveGoal(db, user, c ?? '', 'down')).toBe(false)
    expect(await moveGoal(db, user, a ?? '', 'down')).toBe(true)
    expect(await order()).toEqual([[b, 0], [c, 1], [a, 2]])
    expect(await moveGoal(db, user, archived, 'up')).toBe(false)
    expect(await moveGoal(db, other, c ?? '', 'up')).toBe(false)
    expect(await moveGoal(db, user, randomUUID(), 'up')).toBe(false)
    expect(await order()).toEqual([[b, 0], [c, 1], [a, 2]])
  })

  it('positions stay 0..n-1 after archive, unarchive (goes last) and delete', async () => {
    const { db, graphId, user } = await setup()
    const ids: string[] = []
    for (let i = 0; i < 4; i++) ids.push((await createGoal(db, { userId: user, graphId, targetLevel: 'A1' })).id)
    const [a, b, c, d] = ids
    const order = async () => (await listGoals(db, user)).map((g) => [g.id, g.position])

    await archiveGoal(db, user, b ?? '', new Date())
    expect(await order()).toEqual([[a, 0], [c, 1], [d, 2]])
    expect(await unarchiveGoal(db, user, b ?? '')).toBe(true)
    expect(await order()).toEqual([[a, 0], [c, 1], [d, 2], [b, 3]])
    expect(await deleteGoal(db, user, c ?? '')).toBe(true)
    expect(await order()).toEqual([[a, 0], [d, 1], [b, 2]])
    await archiveGoal(db, user, a ?? '', new Date())
    const e = await createGoal(db, { userId: user, graphId, targetLevel: 'A1' })
    expect(await order()).toEqual([[d, 0], [b, 1], [e.id, 2]])
  })

  it('updateGoal sets days; the database refuses no day and more than seven', async () => {
    const { db, graphId, user } = await setup()
    const goal = await createGoal(db, { userId: user, graphId, targetLevel: 'A1' })
    expect(await updateGoal(db, user, goal.id, { days: 31 })).toMatchObject({ id: goal.id, days: 31 })
    await expect(updateGoal(db, user, goal.id, { days: 0 })).rejects.toThrow()
    await expect(updateGoal(db, user, goal.id, { days: 128 })).rejects.toThrow()
    await expect(createGoal(db, { userId: user, graphId, targetLevel: 'A1', days: 0 })).rejects.toThrow()
    expect((await listGoals(db, user)).map((g) => g.days)).toEqual([31])
  })

  it("updateGoalMinutes changes the user's active goal only", async () => {
    const { db, graphId, user, other } = await setup()
    const active = await createGoal(db, { userId: user, graphId, targetLevel: 'A1', createdAt: new Date('2026-11-01T10:00:00Z') })
    await createGoal(db, { userId: user, graphId, targetLevel: 'A2', createdAt: new Date('2026-11-02T10:00:00Z') })
    const theirs = await createGoal(db, { userId: other, graphId, targetLevel: 'A1' })
    await setActiveGoal(db, user, active.id)
    await setActiveGoal(db, other, theirs.id)

    expect(await updateGoalMinutes(db, user, 45)).toMatchObject({ id: active.id, minutesPerDay: 45 })
    expect((await listGoals(db, user)).map((g) => g.minutesPerDay)).toEqual([45, 20])
    expect((await listGoals(db, other)).map((g) => g.minutesPerDay)).toEqual([20])
  })

  it('updateGoalMinutes without an active goal returns null', async () => {
    const { db, user } = await setup()
    expect(await updateGoalMinutes(db, user, 30)).toBeNull()
  })

  it('a goal has no custom name until one is set; updateGoal changes only the given fields, on the owner\'s goal', async () => {
    const { db, graphId, user, other } = await setup()
    const goal = await createGoal(db, { userId: user, graphId, targetLevel: 'A2' })
    expect(goal.name).toBeNull()

    expect(await updateGoal(db, user, goal.id, { name: 'Trip to Izmir', minutesPerDay: 45 }))
      .toMatchObject({ id: goal.id, name: 'Trip to Izmir', minutesPerDay: 45, targetLevel: 'A2' })
    expect(await updateGoal(db, user, goal.id, { name: null, targetLevel: 'A1' })).toMatchObject({ name: null, targetLevel: 'A1', minutesPerDay: 45 })
    expect(await updateGoal(db, other, goal.id, { name: 'theirs' })).toBeNull()
    expect(await updateGoal(db, user, randomUUID(), { name: 'gone' })).toBeNull()
  })

  it("a goal keeps the learner's details: native language, purpose, interests and deadline; updateGoal changes them", async () => {
    const { db, graphId, user } = await setup()
    expect(await createGoal(db, { userId: user, graphId, targetLevel: 'A2' })).toMatchObject({ nativeLanguage: null, purpose: null, interests: [] })
    const deadline = new Date('2027-05-31T20:59:59.999Z')
    const goal = await createGoal(db, { userId: user, graphId, targetLevel: 'A2', nativeLanguage: 'ar', purpose: 'travel', interests: ['food', 'music'], deadline })
    expect(goal).toMatchObject({ nativeLanguage: 'ar', purpose: 'travel', interests: ['food', 'music'], deadline })

    expect(await updateGoal(db, user, goal.id, { nativeLanguage: 'fa', purpose: null, interests: ['tech'], deadline: null }))
      .toMatchObject({ nativeLanguage: 'fa', purpose: null, interests: ['tech'], deadline: null, targetLevel: 'A2' })
  })

  it('archived goals list only on request; unarchiving brings one back and makes it active when none is', async () => {
    const { db, graphId, user } = await setup()
    const older = await createGoal(db, { userId: user, graphId, targetLevel: 'A1', createdAt: new Date('2026-11-01T10:00:00Z') })
    const newer = await createGoal(db, { userId: user, graphId, targetLevel: 'A2', createdAt: new Date('2026-11-02T10:00:00Z') })
    await setActiveGoal(db, user, newer.id)
    await archiveGoal(db, user, older.id, new Date())

    expect((await listGoals(db, user)).map((g) => g.id)).toEqual([newer.id])
    expect((await listGoals(db, user, { includeArchived: true })).map((g) => g.id)).toEqual([newer.id, older.id])

    expect(await unarchiveGoal(db, user, older.id)).toBe(true)
    expect(await unarchiveGoal(db, user, older.id)).toBe(false)
    expect((await listGoals(db, user)).map((g) => g.id)).toEqual([newer.id, older.id])
    expect(await getActiveGoal(db, user)).toMatchObject({ id: newer.id })

    await archiveGoal(db, user, newer.id, new Date())
    await archiveGoal(db, user, older.id, new Date())
    expect(await getActiveGoal(db, user)).toBeNull()
    expect(await unarchiveGoal(db, user, older.id)).toBe(true)
    expect(await getActiveGoal(db, user)).toMatchObject({ id: older.id })
  })

  it('deleting a goal removes its summaries, memory and own sources; shared sources and other plans stay', async () => {
    const { db, graphId, user, other } = await setup()
    const now = new Date('2026-11-10T10:00:00Z')
    const kept = await createGoal(db, { userId: user, graphId, targetLevel: 'A1', createdAt: new Date('2026-11-01T10:00:00Z') })
    const doomed = await createGoal(db, { userId: user, graphId, targetLevel: 'A2', createdAt: new Date('2026-11-02T10:00:00Z') })
    await setActiveGoal(db, user, doomed.id)
    const summary = { practiced: [], mistakes: [], nextFocus: '' }
    for (const goalId of [kept.id, doomed.id]) {
      await addSummary(db, { userId: user, goalId, kind: 'session', sessionDay: '2026-11-10', summary, now })
      await putDoc(db, { userId: user, scope: goalId, kind: 'recent', body: goalId, now })
    }
    await putDoc(db, { userId: user, scope: 'global', kind: 'preferences', body: 'prefs', now })
    const own = await createSource(db, { userId: user, goalId: doomed.id, kind: 'web', title: 'own', language: 'tr' })
    await insertChunks(db, own.id, [{ ord: 0, text: 'merhaba', norm: 'merhaba', meta: {} }])
    const shared = await createSource(db, { userId: user, goalId: null, kind: 'tatoeba', title: 'Tatoeba', language: 'tr' })

    expect(await deleteGoal(db, other, doomed.id)).toBe(false)
    expect(await deleteGoal(db, user, doomed.id)).toBe(true)
    expect(await deleteGoal(db, user, doomed.id)).toBe(false)

    expect((await listGoals(db, user, { includeArchived: true })).map((g) => g.id)).toEqual([kept.id])
    expect(await getActiveGoal(db, user)).toMatchObject({ id: kept.id })
    expect((await recentSummaries(db, user, 10)).map((s) => s.goalId)).toEqual([kept.id])
    expect((await getDocs(db, user, ['global', kept.id, doomed.id])).map((d) => d.scope).sort()).toEqual(['global', kept.id].sort())
    const sources = await listSources(db, user, { goalId: doomed.id, language: 'tr' })
    expect(sources.map((s) => s.id)).toEqual([shared.id])
    const { rows } = await db.$client.query<{ n: number }>('select count(*)::int as n from library_chunks')
    expect(rows[0]?.n).toBe(0)

    expect(await deleteGoal(db, user, kept.id)).toBe(true)
    expect(await getActiveGoal(db, user)).toBeNull()
  })

  it('deleting an archived goal while another is active leaves the active one', async () => {
    const { db, graphId, user } = await setup()
    const active = await createGoal(db, { userId: user, graphId, targetLevel: 'A1', createdAt: new Date('2026-11-01T10:00:00Z') })
    const archived = await createGoal(db, { userId: user, graphId, targetLevel: 'A2', createdAt: new Date('2026-11-02T10:00:00Z') })
    await setActiveGoal(db, user, active.id)
    await archiveGoal(db, user, archived.id, new Date())
    expect(await deleteGoal(db, user, archived.id)).toBe(true)
    expect(await getActiveGoal(db, user)).toMatchObject({ id: active.id })
  })

  it("migrating a Plan-4 database makes each learner's latest goal the active plan", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'allemni-goals-'))
    try {
      const plan4 = join(dir, 'plan4-migrations')
      cpSync(MIGRATIONS, plan4, { recursive: true })
      const journalPath = join(plan4, 'meta', '_journal.json')
      const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { tag: string }[] }
      const tags = ['0000_init', '0001_fancy_matthew_murdock', '0002_ai_memory', '0003_voice_devices']
      writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.filter((e) => tags.includes(e.tag)) }))

      const dataDir = join(dir, 'data')
      const old = await openDb({ dataDir, migrationsFolder: plan4 })
      // Raw SQL: today's importGraph names graph columns the older table does not have yet.
      const { rows: [graphRow] } = await old.$client.query<{ id: string }>(`insert into graphs (subject, target_language, version, levels, status) values ('turkish', 'tr', 1, '{A1,A2}', 'approved') returning id`)
      const graphId = graphRow?.id ?? ''
      const insertUser = `insert into users (display_name, ui_locale, explanation_locale, time_zone) values ('M', 'en', 'ar', 'UTC') returning id`
      const { rows: [row] } = await old.$client.query<{ id: string }>(insertUser)
      const userId = row?.id ?? ''
      const insertGoal = `insert into goals (user_id, graph_id, target_level, created_at) values ($1, $2, $3, $4) returning id`
      await old.$client.query(insertGoal, [userId, graphId, 'A1', '2026-11-01T10:00:00Z'])
      const { rows: [latest] } = await old.$client.query<{ id: string }>(insertGoal, [userId, graphId, 'A2', '2026-11-05T10:00:00Z'])
      await closeDb(old)

      const db = await openDb({ dataDir })
      expect(await getActiveGoal(db, userId)).toMatchObject({ id: latest?.id, targetLevel: 'A2', startMode: 'new', archivedAt: null })
      await closeDb(db)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('0015 applies on a database made by 0014: plans get every day and positions by creation per learner; nothing else changes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'allemni-db-0015-'))
    try {
      const upTo14 = join(dir, 'migrations')
      cpSync(MIGRATIONS, upTo14, { recursive: true })
      const journalPath = join(upTo14, 'meta', '_journal.json')
      const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { idx: number; tag: string }[] }
      expect(journal.entries.some((e) => e.tag === '0015_rhythm')).toBe(true)
      writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.idx <= 14) }))
      // Later migrations add their own columns; this test is about 0015 alone.
      const upTo15 = join(dir, 'migrations-15')
      cpSync(MIGRATIONS, upTo15, { recursive: true })
      writeFileSync(join(upTo15, 'meta', '_journal.json'), JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.idx <= 15) }))

      const dataDir = join(dir, 'pg')
      const old = await openDb({ dataDir, migrationsFolder: upTo14 })
      const { rows: [graphRow] } = await old.$client.query<{ id: string }>(`insert into graphs (subject, target_language, version, levels, status) values ('turkish', 'tr', 1, '{A1,A2}', 'approved') returning id`)
      const insertUser = `insert into users (display_name, ui_locale, explanation_locale, time_zone) values ($1, 'ar', 'ar', 'Europe/Istanbul') returning id`
      const { rows: [u1] } = await old.$client.query<{ id: string }>(insertUser, ['Mahmoud'])
      const { rows: [u2] } = await old.$client.query<{ id: string }>(insertUser, ['Other'])
      const insertGoal = `insert into goals (user_id, graph_id, target_level, created_at) values ($1, $2, $3, $4) returning id`
      // Inserted newest first, so the order comes from created_at, not from insertion.
      const { rows: [newer] } = await old.$client.query<{ id: string }>(insertGoal, [u1?.id, graphRow?.id, 'B1', '2026-11-05T10:00:00Z'])
      const { rows: [older] } = await old.$client.query<{ id: string }>(insertGoal, [u1?.id, graphRow?.id, 'A2', '2026-11-01T10:00:00Z'])
      const { rows: [theirs] } = await old.$client.query<{ id: string }>(insertGoal, [u2?.id, graphRow?.id, 'A1', '2026-11-03T10:00:00Z'])
      await old.$client.query(`update users set active_goal_id = $1 where id = $2`, [newer?.id, u1?.id])
      const goalsBefore = (await old.execute(sql`select * from goals order by id`)).rows
      const usersBefore = (await old.execute(sql`select * from users order by id`)).rows
      await closeDb(old)

      const db = await openDb({ dataDir, migrationsFolder: upTo15 })
      expect((await listGoals(db, u1?.id ?? '')).map((g) => [g.id, g.position, g.days])).toEqual([[older?.id, 0, 127], [newer?.id, 1, 127]])
      expect((await listGoals(db, u2?.id ?? '')).map((g) => [g.id, g.position, g.days])).toEqual([[theirs?.id, 0, 127]])
      const without = (keys: string[]) => (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).filter(([k]) => !keys.includes(k)))
      expect((await db.execute(sql`select * from goals order by id`)).rows.map(without(['days', 'position']))).toEqual(goalsBefore)
      const usersAfter = (await db.execute(sql`select * from users order by id`)).rows
      expect(usersAfter.every((u) => (u as { week_start: unknown }).week_start === null)).toBe(true)
      expect(usersAfter.map(without(['week_start']))).toEqual(usersBefore)
      await closeDb(db)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
