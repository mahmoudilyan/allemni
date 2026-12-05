import { describe, expect, it } from 'vitest'
import { openDb } from '../client'
import { decideWeekly, getWeekly, saveWeekly } from './weekly'

const USER = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const WEEK = '2026-W46'

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('weekly repo', { timeout: 30_000 }, () => {
  it('round-trips; saving again replaces the payload and keeps decisions', async () => {
    const db = await openDb({})
    expect(await getWeekly(db, USER, WEEK)).toBeNull()

    await saveWeekly(db, { userId: USER, week: WEEK, payload: { summary: 'v1' } })
    await decideWeekly(db, { userId: USER, week: WEEK, suggestionId: 's1', decision: 'accepted' })
    await decideWeekly(db, { userId: USER, week: WEEK, suggestionId: 's2', decision: 'dismissed' })
    await saveWeekly(db, { userId: USER, week: WEEK, payload: { summary: 'v2' } })

    expect(await getWeekly(db, USER, WEEK)).toEqual({
      userId: USER, week: WEEK, payload: { summary: 'v2' }, decided: { s1: 'accepted', s2: 'dismissed' },
    })
  })

  it("another user's id returns nothing and can't decide", async () => {
    const db = await openDb({})
    await saveWeekly(db, { userId: USER, week: WEEK, payload: { summary: 'mine' } })

    expect(await getWeekly(db, OTHER, WEEK)).toBeNull()
    expect(await decideWeekly(db, { userId: OTHER, week: WEEK, suggestionId: 's1', decision: 'accepted' })).toBeNull()
    expect((await getWeekly(db, USER, WEEK))?.decided).toEqual({})
  })
})
