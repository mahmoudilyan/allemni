import { openDb } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { ensureSeedGraph } from './seed'

describe('ensureSeedGraph', () => {
  it('ensureSeedGraph twice imports once', async () => {
    const db = await openDb({})
    const first = await ensureSeedGraph(db)
    const second = await ensureSeedGraph(db)
    expect(second.graphId).toBe(first.graphId)
    const { rows } = await db.$client.query<{ n: number }>('select count(*)::int as n from graphs')
    expect(rows[0]?.n).toBe(1)
  })
})
