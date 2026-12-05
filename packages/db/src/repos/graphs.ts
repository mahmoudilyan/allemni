import { and, asc, count, eq, max, sql } from 'drizzle-orm'
import { type Graph, type GraphNode, validateGraph } from '@allemni/core'
import type { Db } from '../client'
import { goals, type GraphMeta, graphMigrations, graphNodes, type GraphOrigin, graphs, planDrafts } from '../schema'

/** Where a graph came from: the bundled seed, or written by the AI for one learner. */
export interface GraphProvenance {
  origin: GraphOrigin
  ownerId: string | null
  meta: GraphMeta | null
}

function mustBeValid(graph: Graph): Graph {
  const result = validateGraph(graph)
  if (!result.ok) {
    throw new Error(`Invalid graph ${graph.subject} v${graph.version}: ${result.issues.map((i) => JSON.stringify(i)).join('; ')}`)
  }
  return result.graph
}

/** Validates first, then writes the graph and all nodes in one transaction (all-or-nothing). Without `extra`, a seed graph. */
export async function importGraph(db: Db, graph: Graph, status: 'draft' | 'approved', extra?: GraphProvenance): Promise<{ graphId: string }> {
  const valid = mustBeValid(graph)
  return db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: graphs.id }).from(graphs)
      .where(and(eq(graphs.subject, valid.subject), eq(graphs.version, valid.version)))
    if (existing) throw new Error(`Graph ${valid.subject} v${valid.version} already exists (${existing.id})`)
    const [row] = await tx.insert(graphs).values({
      subject: valid.subject, targetLanguage: valid.targetLanguage, version: valid.version, levels: valid.levels, status, ...extra,
    }).returning({ id: graphs.id })
    if (!row) throw new Error('graph insert returned no row')
    if (valid.nodes.length > 0) {
      await tx.insert(graphNodes).values(valid.nodes.map((data, position) => ({ graphId: row.id, nodeId: data.id, position, data })))
    }
    return { graphId: row.id }
  })
}

export async function findGraph(db: Db, subject: string, version: number): Promise<{ graphId: string } | null> {
  const [row] = await db.select({ graphId: graphs.id }).from(graphs)
    .where(and(eq(graphs.subject, subject), eq(graphs.version, version)))
  return row ?? null
}

export async function loadGraph(db: Db, graphId: string): Promise<Graph> {
  const [row] = await db.select().from(graphs).where(eq(graphs.id, graphId))
  if (!row) throw new Error(`Graph ${graphId} not found`)
  const nodes = await db.select({ data: graphNodes.data }).from(graphNodes)
    .where(eq(graphNodes.graphId, graphId)).orderBy(asc(graphNodes.position))
  return { subject: row.subject, targetLanguage: row.targetLanguage, version: row.version, levels: row.levels, nodes: nodes.map((n) => n.data) }
}

/** The graph's origin, owner and meta; null when there is no such graph. */
export async function graphMeta(db: Db, graphId: string): Promise<GraphProvenance | null> {
  const [row] = await db.select({ origin: graphs.origin, ownerId: graphs.ownerId, meta: graphs.meta }).from(graphs).where(eq(graphs.id, graphId))
  return row ?? null
}

/**
 * Appends a rung's nodes to a graph and replaces its meta. The merged graph is validated first (ids, levels,
 * prerequisites, no cycle); positions continue after the last node. All-or-nothing; existing nodes never change.
 */
export async function appendNodes(db: Db, graphId: string, nodes: GraphNode[], meta: GraphMeta): Promise<void> {
  const current = await loadGraph(db, graphId)
  mustBeValid({ ...current, nodes: [...current.nodes, ...nodes] })
  await db.transaction(async (tx) => {
    const [last] = await tx.select({ position: max(graphNodes.position) }).from(graphNodes).where(eq(graphNodes.graphId, graphId))
    const from = (last?.position ?? -1) + 1
    if (nodes.length > 0) await tx.insert(graphNodes).values(nodes.map((data, i) => ({ graphId, nodeId: data.id, position: from + i, data })))
    await tx.update(graphs).set({ meta }).where(eq(graphs.id, graphId))
  })
}

/** Deletes a generated graph no plan and no draft points at. The seed is never deleted. True when it was. */
export async function deleteGraphIfUnused(db: Db, graphId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [goal] = await tx.select({ n: count() }).from(goals).where(eq(goals.graphId, graphId))
    const [draft] = await tx.select({ n: count() }).from(planDrafts).where(eq(planDrafts.graphId, graphId))
    if ((goal?.n ?? 0) > 0 || (draft?.n ?? 0) > 0) return false
    const deleted = await tx.delete(graphs)
      .where(and(eq(graphs.id, graphId), eq(graphs.origin, 'generated'), sql`not exists (select 1 from ${graphMigrations} where ${graphMigrations.fromGraphId} = ${graphId} or ${graphMigrations.toGraphId} = ${graphId})`))
      .returning({ id: graphs.id })
    return deleted.length > 0
  })
}

/** Whether `url` is exactly a source some AI-written graph stores: the only such links the app opens in the browser. */
export async function isPlanSourceUrl(db: Db, url: string): Promise<boolean> {
  const [row] = await db.select({ id: graphs.id }).from(graphs)
    .where(and(eq(graphs.origin, 'generated'), sql`${graphs.meta}->'sources' @> ${JSON.stringify([{ url }])}::jsonb`))
    .limit(1)
  return row !== undefined
}
