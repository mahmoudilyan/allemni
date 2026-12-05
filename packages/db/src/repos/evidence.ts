import { asc, eq } from 'drizzle-orm'
import type { Evidence, EvidenceSource } from '@allemni/core'
import type { Db } from '../client'
import { evidence } from '../schema'

/** Idempotent on e.id (the client submission id). */
export async function recordEvidence(db: Db, e: Evidence & { userId: string }): Promise<{ duplicate: boolean }> {
  const inserted = await db.insert(evidence).values({
    id: e.id, userId: e.userId, nodeId: e.nodeId, source: e.source,
    correct: e.correct, checked: e.checked, sessionDay: e.sessionDay, at: e.at,
  }).onConflictDoNothing({ target: evidence.id }).returning({ id: evidence.id })
  return { duplicate: inserted.length === 0 }
}

export async function listEvidence(db: Db, userId: string): Promise<Evidence[]> {
  const rows = await db.select({
    id: evidence.id, nodeId: evidence.nodeId, source: evidence.source, correct: evidence.correct,
    checked: evidence.checked, sessionDay: evidence.sessionDay, at: evidence.at,
  }).from(evidence).where(eq(evidence.userId, userId)).orderBy(asc(evidence.at), asc(evidence.id))
  // Only recordEvidence and recordReview write this column, both with an EvidenceSource.
  return rows.map((r) => ({ ...r, source: r.source as EvidenceSource }))
}
