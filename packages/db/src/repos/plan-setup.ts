import { eq } from 'drizzle-orm'
import type { Db } from '../client'
import { planSetup, type SetupStep } from '../schema'

export type PlanSetupRow = typeof planSetup.$inferSelect

export async function getPlanSetup(db: Db, goalId: string): Promise<PlanSetupRow | null> {
  const [row] = await db.select().from(planSetup).where(eq(planSetup.goalId, goalId))
  return row ?? null
}

/** Replaces the plan's steps. */
export async function savePlanSetup(db: Db, goalId: string, steps: SetupStep[], now: Date): Promise<void> {
  await db.insert(planSetup).values({ goalId, steps, updatedAt: now })
    .onConflictDoUpdate({ target: planSetup.goalId, set: { steps, updatedAt: now } })
}
