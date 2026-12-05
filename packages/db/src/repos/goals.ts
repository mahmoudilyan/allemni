import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import type { Db } from '../client'
import { goals, librarySources, memoryDocs, sessionSummaries, users } from '../schema'

export type GoalInput = typeof goals.$inferInsert
export type GoalRow = typeof goals.$inferSelect

type Tx = Pick<Db, 'select' | 'update'>

/** The position after the user's last unarchived goal, as a subquery, so an insert or update takes it in the same statement. */
const lastPosition = (userId: string) =>
  sql<number>`(select coalesce(max(${goals.position}) + 1, 0) from ${goals} where ${goals.userId} = ${userId} and ${goals.archivedAt} is null)`

/** Creates a goal; unless `position` is given, it goes last in the learner's order. */
export async function createGoal(db: Db, g: GoalInput): Promise<GoalRow> {
  const [row] = await db.insert(goals).values({ ...g, position: g.position ?? lastPosition(g.userId) }).returning()
  if (!row) throw new Error('goal insert returned no row')
  return row
}

/** The user's goals in the learner's order; archived ones only when asked for, after the others. */
export async function listGoals(db: Db, userId: string, o: { includeArchived?: boolean } = {}): Promise<GoalRow[]> {
  return db.select().from(goals)
    .where(and(eq(goals.userId, userId), o.includeArchived ? undefined : isNull(goals.archivedAt)))
    .orderBy(sql`${goals.archivedAt} is not null`, asc(goals.position), asc(goals.createdAt))
}

/** The user's unarchived goal ids in their order. */
async function orderedIds(tx: Tx, userId: string): Promise<string[]> {
  const rows = await tx.select({ id: goals.id }).from(goals)
    .where(and(eq(goals.userId, userId), isNull(goals.archivedAt)))
    .orderBy(asc(goals.position), asc(goals.createdAt))
  return rows.map((r) => r.id)
}

/** Numbers the given goals 0..n-1 in this order. */
async function renumber(tx: Tx, ids: readonly string[]): Promise<void> {
  for (const [position, id] of ids.entries()) await tx.update(goals).set({ position }).where(eq(goals.id, id))
}

/**
 * Swaps one of the user's unarchived goals with its neighbour and renumbers their unarchived goals 0..n-1.
 * False when the goal is not theirs, is archived, or is already at that end.
 */
export async function moveGoal(db: Db, userId: string, goalId: string, direction: 'up' | 'down'): Promise<boolean> {
  return db.transaction(async (tx) => {
    const ids = await orderedIds(tx, userId)
    const at = ids.indexOf(goalId)
    const to = direction === 'up' ? at - 1 : at + 1
    const neighbour = ids[to]
    if (at < 0 || neighbour === undefined) return false
    ids[to] = goalId
    ids[at] = neighbour
    await renumber(tx, ids)
    return true
  })
}

export async function getActiveGoal(db: Db, userId: string): Promise<GoalRow | null> {
  const [row] = await db.select({ goal: goals }).from(users)
    .innerJoin(goals, eq(goals.id, users.activeGoalId))
    .where(eq(users.id, userId))
  return row?.goal ?? null
}

/** The graph of the first learner's active plan, in one query; null before the first plan or without a learner. */
export async function activeGraphId(db: Db): Promise<string | null> {
  const [row] = await db.select({ graphId: goals.graphId }).from(users)
    .leftJoin(goals, eq(goals.id, users.activeGoalId))
    .orderBy(asc(users.createdAt)).limit(1)
  return row?.graphId ?? null
}

/** Makes one of the user's unarchived goals active. Null, and nothing changes, when the goal is not one. */
export async function setActiveGoal(db: Db, userId: string, goalId: string): Promise<GoalRow | null> {
  const [goal] = await db.select().from(goals)
    .where(and(eq(goals.id, goalId), eq(goals.userId, userId), isNull(goals.archivedAt)))
  if (!goal) return null
  await db.update(users).set({ activeGoalId: goal.id }).where(eq(users.id, userId))
  return goal
}

/** Archives one of the user's goals. If it was active, the first remaining goal in their order (or none) takes over. False when there was nothing to archive. */
export async function archiveGoal(db: Db, userId: string, goalId: string, now: Date): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [archived] = await tx.update(goals).set({ archivedAt: now })
      .where(and(eq(goals.id, goalId), eq(goals.userId, userId), isNull(goals.archivedAt)))
      .returning({ id: goals.id })
    if (!archived) return false
    await handOffActive(tx, userId, goalId)
    await renumber(tx, await orderedIds(tx, userId))
    return true
  })
}

/** Hands active to the user's first unarchived goal in their order (or none), but only if `goalId` held it. */
async function handOffActive(tx: Tx, userId: string, goalId: string): Promise<void> {
  const [next] = await orderedIds(tx, userId)
  await tx.update(users).set({ activeGoalId: next ?? null })
    .where(and(eq(users.id, userId), eq(users.activeGoalId, goalId)))
}

export type GoalPatch = Partial<Pick<GoalRow, 'name' | 'targetLevel' | 'minutesPerDay' | 'nativeLanguage' | 'purpose' | 'interests' | 'deadline' | 'days'>>

/** Changes the given fields of one of the user's goals, archived or not. Null when it is not theirs. */
export async function updateGoal(db: Db, userId: string, goalId: string, patch: GoalPatch): Promise<GoalRow | null> {
  const [row] = await db.update(goals).set(patch)
    .where(and(eq(goals.id, goalId), eq(goals.userId, userId))).returning()
  return row ?? null
}

/** Brings an archived goal back, last in the learner's order; it becomes active when the user has none. False when there was nothing to unarchive. */
export async function unarchiveGoal(db: Db, userId: string, goalId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [back] = await tx.update(goals).set({ archivedAt: null, position: lastPosition(userId) })
      .where(and(eq(goals.id, goalId), eq(goals.userId, userId), isNotNull(goals.archivedAt)))
      .returning({ id: goals.id })
    if (!back) return false
    await tx.update(users).set({ activeGoalId: back.id }).where(and(eq(users.id, userId), isNull(users.activeGoalId)))
    return true
  })
}

/**
 * Deletes one of the user's goals with what belongs only to it: its summaries, its memory documents and
 * its own library sources (their chunks cascade). Cards, reviews, evidence and mistakes belong to the
 * language and stay. If it was active, the first remaining goal in their order (or none) takes over. False when it is not theirs.
 */
export async function deleteGoal(db: Db, userId: string, goalId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [goal] = await tx.select({ id: goals.id }).from(goals).where(and(eq(goals.id, goalId), eq(goals.userId, userId)))
    if (!goal) return false
    // Archived first, so the hand-off below skips it; deleting it would null the active id before the hand-off could see it.
    await tx.update(goals).set({ archivedAt: new Date() }).where(eq(goals.id, goalId))
    await handOffActive(tx, userId, goalId)
    await tx.delete(sessionSummaries).where(and(eq(sessionSummaries.userId, userId), eq(sessionSummaries.goalId, goalId)))
    await tx.delete(memoryDocs).where(and(eq(memoryDocs.userId, userId), eq(memoryDocs.scope, goalId)))
    await tx.delete(librarySources).where(and(eq(librarySources.userId, userId), eq(librarySources.goalId, goalId)))
    await tx.delete(goals).where(eq(goals.id, goalId))
    await renumber(tx, await orderedIds(tx, userId))
    return true
  })
}

/** Sets minutes per day on the user's active goal. Null when the user has no active goal. */
export async function updateGoalMinutes(db: Db, userId: string, minutes: number): Promise<GoalRow | null> {
  const active = await getActiveGoal(db, userId)
  if (!active) return null
  const [row] = await db.update(goals).set({ minutesPerDay: minutes }).where(eq(goals.id, active.id)).returning()
  return row ?? null
}
