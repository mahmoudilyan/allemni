import { describe, expect, it } from 'vitest'
import { openDb } from '../client'
import { addTalkTurn, listTalk } from './talk'

const USER = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const THREAD = '00000000-0000-4000-8000-0000000000b1'
const OTHER_THREAD = '00000000-0000-4000-8000-0000000000b2'
const SUB = '00000000-0000-4000-8000-0000000000a1'
const NOW = new Date('2026-11-11T10:00:00Z')

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('talk repo', { timeout: 30_000 }, () => {
  it('round-trips in insertion order, even with equal timestamps', async () => {
    const db = await openDb({})
    await addTalkTurn(db, { userId: USER, threadId: THREAD, role: 'tutor', text: 'Merhaba!', now: NOW })
    await addTalkTurn(db, { id: SUB, userId: USER, threadId: THREAD, role: 'learner', text: 'Merhaba, nasılsın?', now: NOW })
    await addTalkTurn(db, { userId: USER, threadId: THREAD, role: 'tutor', text: 'İyiyim.', now: NOW })
    await addTalkTurn(db, { userId: USER, threadId: OTHER_THREAD, role: 'tutor', text: 'other thread', now: NOW })

    expect((await listTalk(db, USER, THREAD)).map((t) => [t.role, t.text])).toEqual([
      ['tutor', 'Merhaba!'], ['learner', 'Merhaba, nasılsın?'], ['tutor', 'İyiyim.'],
    ])
  })

  it('duplicate submission id → { duplicate: true } and no second row', async () => {
    const db = await openDb({})
    const turn = { id: SUB, userId: USER, threadId: THREAD, role: 'learner' as const, text: 'ev', now: NOW }
    expect(await addTalkTurn(db, turn)).toEqual({ duplicate: false })
    expect(await addTalkTurn(db, { ...turn, text: 'ev again' })).toEqual({ duplicate: true })
    expect((await listTalk(db, USER, THREAD)).map((t) => t.text)).toEqual(['ev'])
  })

  it("another user's id returns nothing", async () => {
    const db = await openDb({})
    await addTalkTurn(db, { userId: USER, threadId: THREAD, role: 'tutor', text: 'Merhaba!', now: NOW })
    expect(await listTalk(db, OTHER, THREAD)).toEqual([])
  })
})
