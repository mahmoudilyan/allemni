import { describe, expect, it } from 'vitest'
import { openDb } from '../client'
import { listAchievements, saveAchievements } from './achievements'

const USER = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('achievements repo', { timeout: 30_000 }, () => {
  it('saveAchievements is idempotent', async () => {
    const db = await openDb({})
    const first = new Date('2026-11-11T10:00:00Z')
    const later = new Date('2026-11-12T10:00:00Z')

    await saveAchievements(db, USER, ['can_do:tr.a1.can_do.greet', 'level_complete:A1'], first)
    await saveAchievements(db, USER, ['can_do:tr.a1.can_do.greet'], later)
    await saveAchievements(db, USER, [], later)
    await saveAchievements(db, OTHER, ['level_complete:A1'], later)

    const mine = await listAchievements(db, USER)
    expect(mine).toHaveLength(2)
    expect(mine).toEqual(expect.arrayContaining([
      { key: 'can_do:tr.a1.can_do.greet', unlockedAt: first },
      { key: 'level_complete:A1', unlockedAt: first },
    ]))
  })
})
