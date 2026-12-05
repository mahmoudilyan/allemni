import { and, asc, count, desc, eq, inArray, isNull, or, type SQL } from 'drizzle-orm'
import type { Db } from '../client'
import { goals, guruSkills, gurus } from '../schema'
import type { GoalRow } from './goals'

export type GuruRow = typeof gurus.$inferSelect
export type GuruInput = typeof gurus.$inferInsert
export type GuruSkillRow = typeof guruSkills.$inferSelect
/** A skill as given: its order in the list becomes its position. */
export type GuruSkillInput = Pick<GuruSkillRow, 'skillId' | 'kind'>
export type GuruWithSkills = GuruRow & { skills: GuruSkillRow[] }
export type GuruPatch = Partial<Omit<GuruInput, 'id' | 'userId' | 'origin' | 'createdAt' | 'updatedAt'>>

type Tx = Pick<Db, 'select' | 'insert' | 'update' | 'delete'>

/** Presets, plus the user's own Gurus when `userId` is given; null `userId` means presets only. */
function visibleTo(userId: string | null): SQL {
  const preset = isNull(gurus.userId)
  return userId === null ? preset : (or(preset, eq(gurus.userId, userId)) ?? preset)
}

async function withSkills(db: Tx, rows: GuruRow[]): Promise<GuruWithSkills[]> {
  if (rows.length === 0) return []
  const skills = await db.select().from(guruSkills)
    .where(inArray(guruSkills.guruId, rows.map((r) => r.id)))
    .orderBy(asc(guruSkills.position))
  return rows.map((r) => ({ ...r, skills: skills.filter((s) => s.guruId === r.id) }))
}

async function one(db: Tx, row: GuruRow): Promise<GuruWithSkills> {
  const [withRows] = await withSkills(db, [row])
  if (!withRows) throw new Error(`guru ${row.id} lost on read`)
  return withRows
}

async function putSkills(tx: Tx, guruId: string, skills: GuruSkillInput[]): Promise<void> {
  await tx.delete(guruSkills).where(eq(guruSkills.guruId, guruId))
  if (skills.length > 0) await tx.insert(guruSkills).values(skills.map((s, position) => ({ guruId, skillId: s.skillId, kind: s.kind, position })))
}

/**
 * The presets and this user's Gurus: presets first, in `presetOrder` (the shipped order; unknown ones after, by id),
 * then the user's newest first.
 */
export async function listGurus(db: Db, userId: string, presetOrder: readonly string[] = []): Promise<GuruWithSkills[]> {
  const rows = await db.select().from(gurus).where(visibleTo(userId)).orderBy(desc(gurus.createdAt), desc(gurus.id))
  const rank = (r: GuruRow) => {
    const i = presetOrder.indexOf(r.presetId ?? '')
    return i < 0 ? presetOrder.length : i
  }
  const presets = rows.filter((r) => r.origin === 'preset').sort((a, b) => rank(a) - rank(b) || (a.presetId ?? '').localeCompare(b.presetId ?? ''))
  return withSkills(db, [...presets, ...rows.filter((r) => r.origin !== 'preset')])
}

/** A preset, or one of this user's Gurus; null for anything else. */
export async function getGuru(db: Db, userId: string, id: string): Promise<GuruWithSkills | null> {
  const [row] = await db.select().from(gurus).where(and(eq(gurus.id, id), visibleTo(userId)))
  return row ? one(db, row) : null
}

/** The preset row with this stable id ('ahmet'); copies of it are not presets. */
export async function findPreset(db: Db, presetId: string): Promise<GuruWithSkills | null> {
  const [row] = await db.select().from(gurus).where(and(eq(gurus.presetId, presetId), eq(gurus.origin, 'preset')))
  return row ? one(db, row) : null
}

export async function insertGuru(db: Db, row: GuruInput, skills: GuruSkillInput[]): Promise<GuruWithSkills> {
  return db.transaction(async (tx) => {
    const [guru] = await tx.insert(gurus).values(row).returning()
    if (!guru) throw new Error('guru insert returned no row')
    await putSkills(tx, guru.id, skills)
    return one(tx, guru)
  })
}

/**
 * Changes the given fields of a Guru the user can see (`userId` null: presets only), replacing its skills when given,
 * and bumps `updatedAt`. Null when there is no such Guru. Which fields a preset may change is the caller's rule.
 */
export async function updateGuruRow(db: Db, userId: string | null, id: string, patch: GuruPatch, skills?: GuruSkillInput[]): Promise<GuruWithSkills | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx.update(gurus).set({ ...patch, updatedAt: new Date() })
      .where(and(eq(gurus.id, id), visibleTo(userId))).returning()
    if (!row) return null
    if (skills) await putSkills(tx, id, skills)
    return one(tx, row)
  })
}

/** Deletes one of the user's own Gurus (never a preset); its plans fall back to no Guru, its skills go with it. */
export async function deleteGuruRow(db: Db, userId: string, id: string): Promise<boolean> {
  const deleted = await db.delete(gurus).where(and(eq(gurus.id, id), eq(gurus.userId, userId))).returning({ id: gurus.id })
  return deleted.length > 0
}

/** Sets the Guru of one of the user's plans, archived or not; null means Ahmet. Null when it is not their plan. */
export async function setGoalGuru(db: Db, userId: string, goalId: string, guruId: string | null): Promise<GoalRow | null> {
  const [row] = await db.update(goals).set({ guruId }).where(and(eq(goals.id, goalId), eq(goals.userId, userId))).returning()
  return row ?? null
}

/** Moves every plan of the user from one Guru to another, archived and active ones too. Returns how many moved. */
export async function moveGoals(db: Db, userId: string, fromGuruId: string, toGuruId: string): Promise<number> {
  const moved = await db.update(goals).set({ guruId: toGuruId })
    .where(and(eq(goals.userId, userId), eq(goals.guruId, fromGuruId))).returning({ id: goals.id })
  return moved.length
}

/** How many of the user's plans (archived too) each Guru has; the null key counts plans with no Guru. */
export async function countGoalsByGuru(db: Db, userId: string): Promise<Map<string | null, number>> {
  const rows = await db.select({ guruId: goals.guruId, n: count() }).from(goals).where(eq(goals.userId, userId)).groupBy(goals.guruId)
  return new Map(rows.map((r) => [r.guruId, r.n]))
}

/** Gives every plan with no Guru this one. Returns how many it filled. */
export async function backfillGoalGurus(db: Db, guruId: string): Promise<number> {
  const filled = await db.update(goals).set({ guruId }).where(isNull(goals.guruId)).returning({ id: goals.id })
  return filled.length
}
