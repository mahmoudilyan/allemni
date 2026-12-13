import { asc, eq } from 'drizzle-orm'
import type { Db } from '../client'
import { users } from '../schema'

export type UserRow = typeof users.$inferSelect

export async function createUser(
  db: Db,
  u: Pick<UserRow, 'displayName' | 'uiLocale' | 'explanationLocale' | 'timeZone'>,
): Promise<UserRow> {
  const [row] = await db.insert(users).values(u).returning()
  if (!row) throw new Error('user insert returned no row')
  return row
}

/** v0 is single-user: the earliest created user. */
export async function getFirstUser(db: Db): Promise<UserRow | null> {
  const [row] = await db.select().from(users).orderBy(asc(users.createdAt)).limit(1)
  return row ?? null
}

export async function updateUser(
  db: Db,
  id: string,
  patch: Partial<Pick<UserRow, 'displayName' | 'uiLocale' | 'explanationLocale' | 'timeZone' | 'desiredRetention' | 'aiMode' | 'dailyBudgetUsd' | 'voiceAutoplay' | 'voiceRate' | 'ttsProvider' | 'ttsVoiceId' | 'googleVoice' | 'sttProvider' | 'handsFree' | 'speakReplies' | 'endSilenceMs' | 'weekStart' | 'blankBreaks' | 'avatarEnabled' | 'avatarFaceId'>>,
): Promise<UserRow> {
  const [row] = await db.update(users).set(patch).where(eq(users.id, id)).returning()
  if (!row) throw new Error(`User ${id} not found`)
  return row
}
