import type { Graph } from '@allemni/core'
import seed from '@allemni/core/seed/tr-cefr.v1.json'
import { type Db, findGraph, importGraph } from '@allemni/db'

export const SEED = { subject: 'turkish', version: 1 } as const

/** Imports the bundled Turkish graph unless it is already stored. Safe on every launch. */
export async function ensureSeedGraph(db: Db): Promise<{ graphId: string }> {
  return (await findGraph(db, SEED.subject, SEED.version)) ?? importGraph(db, seed as Graph, 'draft')
}
