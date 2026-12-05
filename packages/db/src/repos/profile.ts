import { eq } from 'drizzle-orm'
import type { Db } from '../client'
import { profiles } from '../schema'

export type Profile = typeof profiles.$inferSelect

export async function getProfile(db: Db, userId: string): Promise<Profile | null> {
  const [row] = await db.select().from(profiles).where(eq(profiles.userId, userId))
  return row ?? null
}

export async function upsertProfile(db: Db, p: Profile): Promise<void> {
  const { knownLanguages, context, languagePrefs } = p
  await db.insert(profiles).values(p).onConflictDoUpdate({ target: profiles.userId, set: { knownLanguages, context, languagePrefs } })
}
