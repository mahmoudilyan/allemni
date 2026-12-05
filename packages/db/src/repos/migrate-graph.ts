import { and, eq } from 'drizzle-orm'
import { diffGraphs, type GraphMigrationMap } from '@allemni/core'
import type { Db } from '../client'
import { cards, evidence, graphMigrations, mistakes } from '../schema'
import { loadGraph } from './graphs'

/** Diffs the two stored graphs and saves the complete map. Throws while any old id is unmapped. */
export async function saveGraphMigration(
  db: Db,
  fromGraphId: string,
  toGraphId: string,
  explicit: GraphMigrationMap,
): Promise<GraphMigrationMap> {
  const { map, unmapped } = diffGraphs(await loadGraph(db, fromGraphId), await loadGraph(db, toGraphId), explicit)
  if (unmapped.length > 0) throw new Error(`Unmapped node ids: ${unmapped.join(', ')}`)
  await db.insert(graphMigrations).values({ fromGraphId, toGraphId, map })
  return map
}

/**
 * Rewrites one user's cards, evidence and mistakes onto the new graph's node ids, in one transaction.
 * `removed` deletes the cards and parks evidence/mistakes under `removed:<old>`. Re-running is a no-op.
 * Counts are rows changed (updated or deleted) per table.
 */
export async function migrateUserToGraph(
  db: Db,
  userId: string,
  fromGraphId: string,
  toGraphId: string,
): Promise<{ cards: number; evidence: number; mistakes: number }> {
  const [row] = await db.select({ map: graphMigrations.map }).from(graphMigrations)
    .where(and(eq(graphMigrations.fromGraphId, fromGraphId), eq(graphMigrations.toGraphId, toGraphId)))
  if (!row) throw new Error(`No migration saved from graph ${fromGraphId} to ${toGraphId}`)
  const { map } = row

  // Rows are picked by their current node id before any write, so chains (A→B while old B is removed) stay correct.
  return db.transaction(async (tx) => {
    const [cardRows, evidenceRows, mistakeRows] = await Promise.all([
      tx.select({ id: cards.id, nodeId: cards.nodeId }).from(cards).where(eq(cards.userId, userId)),
      tx.select({ id: evidence.id, nodeId: evidence.nodeId }).from(evidence).where(eq(evidence.userId, userId)),
      tx.select({ id: mistakes.id, nodeId: mistakes.nodeId }).from(mistakes).where(eq(mistakes.userId, userId)),
    ])

    const plan = (rows: { id: string; nodeId: string }[]) => rows.flatMap((r) => {
      const mapping = map[r.nodeId]
      if (!mapping || mapping.kind === 'same') return []
      return [{ id: r.id, removed: mapping.kind === 'removed', nodeId: mapping.kind === 'removed' ? `removed:${r.nodeId}` : mapping.to }]
    })
    const cardPlan = plan(cardRows)
    const evidencePlan = plan(evidenceRows)
    const mistakePlan = plan(mistakeRows)

    for (const c of cardPlan) {
      if (c.removed) await tx.delete(cards).where(eq(cards.id, c.id))
      else await tx.update(cards).set({ nodeId: c.nodeId }).where(eq(cards.id, c.id))
    }
    for (const e of evidencePlan) await tx.update(evidence).set({ nodeId: e.nodeId }).where(eq(evidence.id, e.id))
    for (const m of mistakePlan) await tx.update(mistakes).set({ nodeId: m.nodeId }).where(eq(mistakes.id, m.id))

    return { cards: cardPlan.length, evidence: evidencePlan.length, mistakes: mistakePlan.length }
  })
}
