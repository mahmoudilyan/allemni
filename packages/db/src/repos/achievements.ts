import { eq } from 'drizzle-orm'
import type { AchievementKey } from '@allemni/core'
import type { Db } from '../client'
import { achievements } from '../schema'

export async function listAchievements(db: Db, userId: string): Promise<{ key: AchievementKey; unlockedAt: Date }[]> {
  const rows = await db.select({ key: achievements.key, unlockedAt: achievements.unlockedAt }).from(achievements)
    .where(eq(achievements.userId, userId)).orderBy(achievements.unlockedAt, achievements.key)
  // Only saveAchievements writes this column, always with an AchievementKey.
  return rows.map((r) => ({ key: r.key as AchievementKey, unlockedAt: r.unlockedAt }))
}

/** Keeps the first unlock time: a key the user already has is left untouched. */
export async function saveAchievements(db: Db, userId: string, keys: AchievementKey[], now: Date): Promise<void> {
  if (keys.length === 0) return
  await db.insert(achievements).values(keys.map((key) => ({ userId, key, unlockedAt: now })))
    .onConflictDoNothing({ target: [achievements.userId, achievements.key] })
}
