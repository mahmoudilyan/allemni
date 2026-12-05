import { describe, expect, it } from 'vitest'
import { openDb } from '../client'
import { assumeNodes, listAssumed } from './assumed'

const USER = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const NOW = new Date('2026-11-11T10:00:00Z')

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('assumed repo', { timeout: 30_000 }, () => {
  it('assumeNodes round-trips and counts only new rows', async () => {
    const db = await openDb({})
    expect(await assumeNodes(db, { userId: USER, nodeIds: ['a', 'b'], source: 'placement', now: NOW })).toBe(2)
    expect(await assumeNodes(db, { userId: USER, nodeIds: ['b', 'c'], source: 'placement', now: NOW })).toBe(1)
    expect(await assumeNodes(db, { userId: USER, nodeIds: [], source: 'placement', now: NOW })).toBe(0)

    expect(await listAssumed(db, USER)).toEqual(new Set(['a', 'b', 'c']))
  })

  it("another user's id returns nothing", async () => {
    const db = await openDb({})
    await assumeNodes(db, { userId: USER, nodeIds: ['a'], source: 'placement', now: NOW })
    expect(await listAssumed(db, OTHER)).toEqual(new Set())
  })
})
