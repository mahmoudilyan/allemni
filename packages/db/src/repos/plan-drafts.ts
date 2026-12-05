import { and, desc, eq, isNull, ne, sql } from 'drizzle-orm'
import type { Db } from '../client'
import { type DraftStep, planDrafts } from '../schema'

export type PlanDraftRow = typeof planDrafts.$inferSelect
export type PlanDraftInput = typeof planDrafts.$inferInsert
export type PlanDraftPatch = Partial<Pick<PlanDraftRow, 'status' | 'steps' | 'graphId' | 'goalId' | 'guruId' | 'name' | 'intro' | 'levels' | 'input'>> & { updatedAt: Date }

export async function createDraft(db: Db, d: PlanDraftInput): Promise<PlanDraftRow> {
  const [row] = await db.insert(planDrafts).values(d).returning()
  if (!row) throw new Error('plan draft insert returned no row')
  return row
}

/** One of the learner's drafts; null when it is not theirs. */
export async function getDraft(db: Db, userId: string, id: string): Promise<PlanDraftRow | null> {
  const [row] = await db.select().from(planDrafts).where(and(eq(planDrafts.id, id), eq(planDrafts.userId, userId)))
  return row ?? null
}

/**
 * The learner's drafts, newest first. `open`: only those not cancelled and not yet a plan (no later rungs of made plans).
 * `goalId`: only the later rungs being written for that plan.
 */
export async function listDrafts(db: Db, userId: string, o: { open?: boolean; goalId?: string } = {}): Promise<PlanDraftRow[]> {
  return db.select().from(planDrafts)
    .where(and(
      eq(planDrafts.userId, userId),
      o.open ? and(ne(planDrafts.status, 'cancelled'), isNull(planDrafts.goalId)) : undefined,
      o.goalId ? eq(planDrafts.goalId, o.goalId) : undefined,
    ))
    .orderBy(desc(planDrafts.createdAt))
}

/** Replaces the draft's steps. */
export async function saveDraftSteps(db: Db, id: string, steps: DraftStep[], now: Date): Promise<void> {
  await db.update(planDrafts).set({ steps, updatedAt: now }).where(eq(planDrafts.id, id))
}

export async function updateDraft(db: Db, id: string, patch: PlanDraftPatch): Promise<PlanDraftRow | null> {
  const [row] = await db.update(planDrafts).set(patch).where(eq(planDrafts.id, id)).returning()
  return row ?? null
}

/** False when it is not the learner's draft. */
export async function deleteDraft(db: Db, userId: string, id: string): Promise<boolean> {
  const deleted = await db.delete(planDrafts).where(and(eq(planDrafts.id, id), eq(planDrafts.userId, userId))).returning({ id: planDrafts.id })
  return deleted.length > 0
}

/** Adds what one AI call cost, in the database, so concurrent calls never lose a sum. */
export async function addDraftSpend(db: Db, id: string, usd: number): Promise<void> {
  await db.update(planDrafts).set({ spentUsd: sql`${planDrafts.spentUsd} + ${usd}` }).where(eq(planDrafts.id, id))
}
