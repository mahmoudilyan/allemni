import { and, eq, sql } from 'drizzle-orm'
import type { Db } from '../client'
import { aiCalls } from '../schema'

export async function logAiCall(
  db: Db,
  c: {
    userId: string; task: string; model: string; ok: boolean; error?: string
    inputTokens: number; outputTokens: number; costUsd: number; localDay: string; now: Date
  },
): Promise<void> {
  await db.insert(aiCalls).values({
    userId: c.userId, task: c.task, model: c.model, ok: c.ok, error: c.error ?? null,
    inputTokens: c.inputTokens, outputTokens: c.outputTokens, costUsd: c.costUsd, localDay: c.localDay, at: c.now,
  })
}

/** Total cost in USD of the user's calls on localDay, failed calls included. */
export async function spentOnDay(db: Db, userId: string, localDay: string): Promise<number> {
  const [row] = await db.select({ total: sql<number>`coalesce(sum(${aiCalls.costUsd}), 0)`.mapWith(Number) })
    .from(aiCalls).where(and(eq(aiCalls.userId, userId), eq(aiCalls.localDay, localDay)))
  return row?.total ?? 0
}
