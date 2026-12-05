import { describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'
import { openDb } from '../client'
import { createCard, listDue } from './cards'
import { listMistakes, recentMistakeNodeIds, recordMistake } from './mistakes'

const USER = '00000000-0000-4000-8000-000000000001'
const A = 'tr.a1.grammar.dative'
const B = 'tr.a1.grammar.locative'

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('mistakes repo', { timeout: 30_000 }, () => {
  it('recordMistake missing creates a card', async () => {
    const db = await openDb({})
    const at = new Date('2026-11-11T10:00:00Z')
    const actions = await recordMistake(db, USER, {
      id: '00000000-0000-4000-8000-0000000000b1', nodeId: A, kind: 'missing',
      utterance: 'okula', correction: 'to the school', source: 'chat', at,
    })

    expect(actions).toEqual([{ kind: 'create_card', nodeId: A, front: 'okula', back: 'to the school' }])
    const cards = await db.execute(sql`select node_id, front, back from cards`)
    expect(cards.rows).toEqual([{ node_id: A, front: 'okula', back: 'to the school' }])
    expect(await listDue(db, USER, at, 10)).toHaveLength(1)
    const mistakes = await db.execute(sql`select kind from mistakes`)
    expect(mistakes.rows).toEqual([{ kind: 'missing' }])
  })

  it('recordMistake confusion boosts both cards', async () => {
    const db = await openDb({})
    const created = new Date('2026-11-01T10:00:00Z')
    const a = await createCard(db, { userId: USER, nodeId: A, front: 'a', back: 'a', now: created })
    const b = await createCard(db, { userId: USER, nodeId: B, front: 'b', back: 'b', now: created })
    await db.execute(sql`update cards set fsrs = jsonb_set(fsrs, '{due}', '"2027-01-01T00:00:00.000Z"')`)
    const at = new Date('2026-11-11T10:00:00Z')
    expect(await listDue(db, USER, at, 10)).toEqual([])

    await recordMistake(db, USER, {
      id: '00000000-0000-4000-8000-0000000000b2', nodeId: A, kind: 'confusion', confusedWithNodeId: B,
      utterance: 'okulda gidiyorum', correction: 'okula gidiyorum', source: 'chat', at,
    })

    const due = await listDue(db, USER, at, 10)
    expect(due.map((d) => d.cardId).sort()).toEqual([a, b].sort())
  })

  it('recentMistakeNodeIds is distinct and newest first', async () => {
    const db = await openDb({})
    const C = 'tr.a1.grammar.accusative'
    const mistake = (n: number, nodeId: string, at: string) => recordMistake(db, USER, {
      id: `00000000-0000-4000-8000-0000000000d${n}`, nodeId, kind: 'slip',
      utterance: 'x', correction: 'y', source: 'chat', at: new Date(at),
    })
    await mistake(1, C, '2026-11-01T10:00:00Z')
    await mistake(2, A, '2026-11-09T10:00:00Z')
    await mistake(3, B, '2026-11-10T10:00:00Z')
    await mistake(4, A, '2026-11-11T10:00:00Z')
    await recordMistake(db, '00000000-0000-4000-8000-000000000002', {
      id: '00000000-0000-4000-8000-0000000000d5', nodeId: C, kind: 'slip',
      utterance: 'x', correction: 'y', source: 'chat', at: new Date('2026-11-11T11:00:00Z'),
    })

    expect(await recentMistakeNodeIds(db, USER, new Date('2026-11-05T00:00:00Z'), 10)).toEqual([A, B])
    expect(await recentMistakeNodeIds(db, USER, new Date('2026-10-01T00:00:00Z'), 2)).toEqual([A, B])
  })

  it('listMistakes returns the user\'s mistakes since a time, newest first', async () => {
    const db = await openDb({})
    const mistake = (n: number, userId: string, at: string) => recordMistake(db, userId, {
      id: `00000000-0000-4000-8000-0000000000e${n}`, nodeId: A, kind: 'slip',
      utterance: `u${n}`, correction: `c${n}`, source: 'chat', at: new Date(at),
    })
    await mistake(1, USER, '2026-11-01T10:00:00Z')
    await mistake(2, USER, '2026-11-10T10:00:00Z')
    await mistake(3, USER, '2026-11-11T10:00:00Z')
    await mistake(4, '00000000-0000-4000-8000-000000000002', '2026-11-11T11:00:00Z')

    const since = await listMistakes(db, USER, { since: new Date('2026-11-05T00:00:00Z'), limit: 10 })
    expect(since.map((m) => [m.utterance, m.correction, m.nodeId, m.at.toISOString()])).toEqual([
      ['u3', 'c3', A, '2026-11-11T10:00:00.000Z'],
      ['u2', 'c2', A, '2026-11-10T10:00:00.000Z'],
    ])
    expect((await listMistakes(db, USER, { since: new Date(0), limit: 1 })).map((m) => m.utterance)).toEqual(['u3'])
  })
})
