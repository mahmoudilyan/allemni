import { describe, expect, it } from 'vitest'
import { openDb } from '../client'
import { logAiCall, spentOnDay } from './ai-calls'

const USER = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const NOW = new Date('2026-11-11T10:00:00Z')
const call = { task: 'explain', model: 'claude-haiku-5-5', ok: true, inputTokens: 1200, outputTokens: 300, now: NOW }

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('ai-calls repo', { timeout: 30_000 }, () => {
  it('spentOnDay sums only that day and that user', async () => {
    const db = await openDb({})
    await logAiCall(db, { ...call, userId: USER, costUsd: 0.25, localDay: '2026-11-11' })
    await logAiCall(db, { ...call, userId: USER, ok: false, error: 'schema', costUsd: 0.5, localDay: '2026-11-11' })
    await logAiCall(db, { ...call, userId: USER, costUsd: 4, localDay: '2026-11-10' })
    await logAiCall(db, { ...call, userId: OTHER, costUsd: 8, localDay: '2026-11-11' })

    expect(await spentOnDay(db, USER, '2026-11-11')).toBeCloseTo(0.75)
    expect(await spentOnDay(db, USER, '2026-11-12')).toBe(0)
    expect(await spentOnDay(db, OTHER, '2026-11-10')).toBe(0)
  })
})
