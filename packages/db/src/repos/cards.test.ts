import { describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'
import { openDb, type Db } from '../client'
import { countDue, createCard, createCardsForNode, getCards, listDue, nodeIdsWithCards, recordReview } from './cards'

const USER = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const SUB = '00000000-0000-4000-8000-0000000000a1'
const NODE = 'tr.a1.grammar.vowel-harmony-2way'

const count = async (db: Db, table: string): Promise<number> => {
  const res = await db.execute(sql.raw(`select count(*)::int as n from ${table}`))
  return (res.rows[0] as { n: number }).n
}

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('cards repo', { timeout: 30_000 }, () => {
  it('recordReview twice with same submissionId changes card once', async () => {
    const db = await openDb({})
    const now = new Date('2026-11-11T10:00:00Z')
    const cardId = await createCard(db, { userId: USER, nodeId: NODE, front: 'ev', back: 'house', now })
    const review = { submissionId: SUB, userId: USER, cardId, outcome: { correct: true, hintsUsed: 0, attempts: 1 }, now, timeZone: 'UTC' }

    const first = await recordReview(db, review)
    const second = await recordReview(db, { ...review, now: new Date('2026-11-11T10:05:00Z') })

    expect(first.duplicate).toBe(false)
    expect(second.duplicate).toBe(true)
    expect(second.card).toEqual(first.card)
    expect(first.card.reps).toBe(1)
    expect(await count(db, 'reviews')).toBe(1)
    expect(await count(db, 'evidence')).toBe(1)
  })

  it('recordReview writes evidence with local session_day', async () => {
    const db = await openDb({})
    const now = new Date('2026-11-11T22:30:00Z') // 01:30 on Nov 12 in Istanbul (UTC+3)
    const cardId = await createCard(db, { userId: USER, nodeId: NODE, front: 'ev', back: 'house', now })
    await recordReview(db, { submissionId: SUB, userId: USER, cardId, outcome: { correct: false, hintsUsed: 0, attempts: 1 }, now, timeZone: 'Europe/Istanbul' })

    const res = await db.execute(sql`select node_id, source, correct, checked, session_day from evidence`)
    expect(res.rows).toEqual([{ node_id: NODE, source: 'review', correct: false, checked: true, session_day: '2026-11-12' }])
  })

  it("listDue returns only this user's cards", async () => {
    const db = await openDb({})
    const now = new Date('2026-11-11T10:00:00Z')
    const mine = await createCard(db, { userId: USER, nodeId: NODE, front: 'ev', back: 'house', now })
    await createCard(db, { userId: OTHER, nodeId: NODE, front: 'ev', back: 'house', now })

    expect(await listDue(db, USER, now, 10)).toEqual([{ cardId: mine, nodeId: NODE }])
  })

  it('createCardsForNode creates n cards, second call returns 0', async () => {
    const db = await openDb({})
    const now = new Date('2026-11-11T10:00:00Z')
    const faces = [{ front: 'ev', back: 'house' }, { front: 'okul', back: 'school' }]

    expect(await createCardsForNode(db, { userId: USER, nodeId: NODE, faces, now })).toBe(2)
    expect(await createCardsForNode(db, { userId: USER, nodeId: NODE, faces, now })).toBe(0)
    expect(await createCardsForNode(db, { userId: OTHER, nodeId: NODE, faces: faces.slice(0, 1), now })).toBe(1)

    expect(await count(db, 'cards')).toBe(3)
    expect(await nodeIdsWithCards(db, USER)).toEqual(new Set([NODE]))
    expect(await listDue(db, USER, now, 10)).toHaveLength(2)
  })

  it("getCards keeps requested order and ignores other users' cards", async () => {
    const db = await openDb({})
    const now = new Date('2026-11-11T10:00:00Z')
    const a = await createCard(db, { userId: USER, nodeId: NODE, front: 'a', back: 'A', now })
    const b = await createCard(db, { userId: USER, nodeId: 'tr.a1.grammar.dative', front: { t: 'b' }, back: 'B', now })
    const theirs = await createCard(db, { userId: OTHER, nodeId: NODE, front: 'x', back: 'X', now })

    expect(await getCards(db, USER, [b, theirs, a])).toEqual([
      { cardId: b, nodeId: 'tr.a1.grammar.dative', front: { t: 'b' }, back: 'B', state: 'new' },
      { cardId: a, nodeId: NODE, front: 'a', back: 'A', state: 'new' },
    ])
    expect(await getCards(db, USER, [])).toEqual([])
  })

  it('recordReview with retention 0.95 schedules earlier than 0.8', async () => {
    const db = await openDb({})
    const created = new Date('2026-11-01T10:00:00Z')
    const outcome = { correct: true, hintsUsed: 0, attempts: 1 }
    const strict = await createCard(db, { userId: USER, nodeId: NODE, front: 'a', back: 'A', now: created })
    const loose = await createCard(db, { userId: USER, nodeId: NODE, front: 'b', back: 'B', now: created })

    let high = (await recordReview(db, { submissionId: SUB, userId: USER, cardId: strict, outcome, now: created, timeZone: 'UTC', retention: 0.95 })).card
    let low = (await recordReview(db, { submissionId: '00000000-0000-4000-8000-0000000000a2', userId: USER, cardId: loose, outcome, now: created, timeZone: 'UTC', retention: 0.8 })).card
    high = (await recordReview(db, { submissionId: '00000000-0000-4000-8000-0000000000a3', userId: USER, cardId: strict, outcome, now: high.due, timeZone: 'UTC', retention: 0.95 })).card
    low = (await recordReview(db, { submissionId: '00000000-0000-4000-8000-0000000000a4', userId: USER, cardId: loose, outcome, now: low.due, timeZone: 'UTC', retention: 0.8 })).card

    expect(high.due.getTime()).toBeLessThan(low.due.getTime())
  })

  it('createCardsForNode with due schedules the cards then', async () => {
    const db = await openDb({})
    const now = new Date('2026-11-11T10:00:00Z')
    const tomorrow = new Date('2026-11-12T10:00:00Z')
    await createCardsForNode(db, { userId: USER, nodeId: NODE, faces: [{ front: 'ev', back: 'house' }], now, due: tomorrow })

    expect(await listDue(db, USER, now, 10)).toEqual([])
    expect(await listDue(db, USER, tomorrow, 10)).toHaveLength(1)
  })

  it("countDue counts only the given nodes' due cards, 0 for none, and agrees with listDue", async () => {
    const db = await openDb({})
    const now = new Date('2026-11-11T10:00:00Z')
    const later = new Date('2026-11-12T10:00:00Z')
    const other = 'tr.a1.vocab_set.greetings'
    await createCardsForNode(db, { userId: USER, nodeId: NODE, faces: [{ front: 'a', back: 'b' }, { front: 'c', back: 'd' }], now })
    await createCardsForNode(db, { userId: USER, nodeId: other, faces: [{ front: 'e', back: 'f' }], now })
    await createCardsForNode(db, { userId: USER, nodeId: 'tr.a1.grammar.later', faces: [{ front: 'g', back: 'h' }], now, due: later })
    await createCard(db, { userId: OTHER, nodeId: NODE, front: 'x', back: 'y', now })

    expect(await countDue(db, USER, now, [NODE])).toBe(2)
    expect(await countDue(db, USER, now, [NODE, other])).toBe(3)
    expect(await countDue(db, USER, now, [NODE, other, 'tr.a1.grammar.later'])).toBe(3)
    expect(await countDue(db, USER, later, [NODE, other, 'tr.a1.grammar.later'])).toBe(4)
    expect(await countDue(db, USER, now, [])).toBe(0)
    for (const ids of [[NODE], [NODE, other], [other, 'tr.a1.grammar.later']]) {
      for (const at of [now, later]) expect(await countDue(db, USER, at, ids)).toBe((await listDue(db, USER, at, 200, ids)).length)
    }
  })
})
