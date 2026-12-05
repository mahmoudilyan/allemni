import { describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'
import { openDb } from '../client'
import { listEvidence, recordEvidence } from './evidence'

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('evidence repo', { timeout: 30_000 }, () => {
  it('recordEvidence twice with same id records once', async () => {
    const db = await openDb({})
    const e = {
      id: '00000000-0000-4000-8000-0000000000c1', userId: '00000000-0000-4000-8000-000000000001',
      nodeId: 'tr.a1.grammar.dative', source: 'exercise' as const, correct: true, checked: true,
      sessionDay: '2026-11-11', at: new Date('2026-11-11T10:00:00Z'),
    }

    expect(await recordEvidence(db, e)).toEqual({ duplicate: false })
    expect(await recordEvidence(db, e)).toEqual({ duplicate: true })
    const res = await db.execute(sql`select count(*)::int as n from evidence`)
    expect(res.rows).toEqual([{ n: 1 }])
  })

  it('listEvidence returns Evidence with Date at', async () => {
    const db = await openDb({})
    const user = '00000000-0000-4000-8000-000000000001'
    const e = {
      id: '00000000-0000-4000-8000-0000000000c2', nodeId: 'tr.a1.grammar.dative', source: 'exercise' as const,
      correct: false, checked: true, sessionDay: '2026-11-11', at: new Date('2026-11-11T10:00:00Z'),
    }
    await recordEvidence(db, { ...e, userId: user })
    await recordEvidence(db, { ...e, id: '00000000-0000-4000-8000-0000000000c3', userId: '00000000-0000-4000-8000-000000000002' })

    const listed = await listEvidence(db, user)
    expect(listed).toEqual([e])
    expect(listed[0]?.at).toBeInstanceOf(Date)
  })
})
