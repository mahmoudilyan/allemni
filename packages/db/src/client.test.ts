import { describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'
import { fileURLToPath } from 'node:url'
import { closeDb, openDb } from './client'

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('openDb', { timeout: 30_000 }, () => {
  it('openDb accepts an explicit migrationsFolder', async () => {
    const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url))
    const db = await openDb({ migrationsFolder })
    const res = await db.execute(sql`select count(*)::int as n from users`)
    expect(res.rows).toEqual([{ n: 0 }])
    await closeDb(db)
    await expect(db.execute(sql`select 1`)).rejects.toThrow()
    await expect(openDb({ migrationsFolder: '/nonexistent/migrations' })).rejects.toThrow()
  })
})
