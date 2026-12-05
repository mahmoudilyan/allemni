import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import type { Db } from '../client'
import { devices } from '../schema'

export type Device = typeof devices.$inferSelect

export async function createDevice(db: Db, d: Pick<Device, 'userId' | 'name' | 'tokenHash'>): Promise<Device> {
  const [row] = await db.insert(devices).values(d).returning()
  if (!row) throw new Error('device insert returned no row')
  return row
}

/** Null for unknown and revoked tokens. */
export async function findActiveDeviceByHash(db: Db, tokenHash: string): Promise<Device | null> {
  const [row] = await db.select().from(devices).where(and(eq(devices.tokenHash, tokenHash), isNull(devices.revokedAt)))
  return row ?? null
}

export async function touchDevice(db: Db, id: string, now: Date): Promise<void> {
  await db.update(devices).set({ lastSeenAt: now }).where(eq(devices.id, id))
}

/** Revoking twice keeps the first revocation time. */
export async function revokeDevice(db: Db, id: string, now: Date): Promise<void> {
  await db.update(devices).set({ revokedAt: now }).where(and(eq(devices.id, id), isNull(devices.revokedAt)))
}

/** Active first, newest first. */
export async function listDevices(db: Db, userId: string): Promise<Device[]> {
  return db.select().from(devices).where(eq(devices.userId, userId))
    .orderBy(sql`${devices.revokedAt} is not null`, desc(devices.seq))
}
