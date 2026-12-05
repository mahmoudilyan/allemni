import { PGlite } from '@electric-sql/pglite'
import { vector } from '@electric-sql/pglite-pgvector'
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { fileURLToPath } from 'node:url'
import * as schema from './schema'

export type Db = PgliteDatabase<typeof schema> & { $client: PGlite }

const MIGRATIONS = fileURLToPath(new URL('../migrations', import.meta.url))

/**
 * Opens PGlite (in-memory when dataDir is undefined) and applies all migrations.
 * Bundled callers (Electron main) pass migrationsFolder, since import.meta.url no longer points at this package.
 */
export async function openDb(opts: { dataDir?: string; migrationsFolder?: string }): Promise<Db> {
  const db = drizzle(new PGlite({ dataDir: opts.dataDir, extensions: { vector } }), { schema })
  await migrate(db, { migrationsFolder: opts.migrationsFolder ?? MIGRATIONS })
  return db
}

export async function closeDb(db: Db): Promise<void> {
  await db.$client.close()
}
