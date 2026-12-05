import { describe, expect, it } from 'vitest'
import { openDb } from '../client'
import { addSummary, recentSummaries } from './summaries'

const USER = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const at = (day: number) => new Date(Date.UTC(2026, 10, day, 10))
const summary = (focus: string) => ({ practiced: ['tr.a1.grammar.dative'], mistakes: ['eve → evde'], nextFocus: focus })

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('summaries repo', { timeout: 30_000 }, () => {
  it('round-trips and returns the n most recent, newest first', async () => {
    const db = await openDb({})
    await addSummary(db, { userId: USER, kind: 'session', sessionDay: '2026-11-09', summary: summary('a'), now: at(9) })
    const talk = await addSummary(db, { userId: USER, kind: 'talk', sessionDay: '2026-11-10', summary: summary('b'), now: at(10) })
    const latest = await addSummary(db, { userId: USER, kind: 'session', sessionDay: '2026-11-11', summary: summary('c'), now: at(11) })

    expect(talk).toMatchObject({ userId: USER, kind: 'talk', sessionDay: '2026-11-10', summary: summary('b'), at: at(10) })
    expect((await recentSummaries(db, USER, 2)).map((s) => s.id)).toEqual([latest.id, talk.id])
  })

  it("another user's id returns nothing", async () => {
    const db = await openDb({})
    await addSummary(db, { userId: USER, kind: 'talk', sessionDay: '2026-11-11', summary: summary('a'), now: at(11) })
    expect(await recentSummaries(db, OTHER, 5)).toEqual([])
  })

  it("filters by plan and by time when asked", async () => {
    const db = await openDb({})
    const { rows } = await db.$client.query<{ id: string }>(
      `insert into graphs (subject, version, levels, status) values ('t', 1, '{A1}', 'approved') returning id`,
    )
    const graphId = rows[0]?.id
    const plan = async () => (await db.$client.query<{ id: string }>('insert into goals (user_id, graph_id, target_level) values ($1, $2, $3) returning id', [USER, graphId, 'A1'])).rows[0]?.id ?? ''
    const [a, b] = [await plan(), await plan()]
    const old = await addSummary(db, { userId: USER, goalId: b, kind: 'session', sessionDay: '2026-11-01', summary: summary('old'), now: at(1) })
    await addSummary(db, { userId: USER, goalId: a, kind: 'session', sessionDay: '2026-11-10', summary: summary('a'), now: at(10) })
    const fresh = await addSummary(db, { userId: USER, goalId: b, kind: 'talk', sessionDay: '2026-11-11', summary: summary('b'), now: at(11) })

    expect(fresh.goalId).toBe(b)
    expect((await recentSummaries(db, USER, 5, { goalId: b })).map((s) => s.id)).toEqual([fresh.id, old.id])
    expect((await recentSummaries(db, USER, 5, { goalId: b, since: at(5) })).map((s) => s.id)).toEqual([fresh.id])
    expect(await recentSummaries(db, USER, 5)).toHaveLength(3)
  })
})
