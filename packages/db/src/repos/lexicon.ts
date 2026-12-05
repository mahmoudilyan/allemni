import { and, asc, eq, sql } from 'drizzle-orm'
import type { Db } from '../client'
import { dictionaryEntries, lexicon } from '../schema'

export type DictionaryRow = typeof dictionaryEntries.$inferSelect
export type DictionaryInput = Omit<DictionaryRow, 'id'>

const INSERT_BATCH = 1_000

/** A word already ranked takes the new rank. */
export async function upsertLexicon(db: Db, lang: string, rows: { word: string; rank: number }[]): Promise<void> {
  for (let i = 0; i < rows.length; i += INSERT_BATCH) {
    const batch = rows.slice(i, i + INSERT_BATCH).map((r) => ({ lang, ...r }))
    await db.insert(lexicon).values(batch)
      .onConflictDoUpdate({ target: [lexicon.lang, lexicon.word], set: { rank: sql`excluded.rank` } })
  }
}

/** Frequency rank (1 = most common), or null when the word isn't listed. */
export async function rankOf(db: Db, lang: string, word: string): Promise<number | null> {
  const [row] = await db.select({ rank: lexicon.rank }).from(lexicon).where(and(eq(lexicon.lang, lang), eq(lexicon.word, word)))
  return row?.rank ?? null
}

export async function insertDictionary(db: Db, rows: DictionaryInput[]): Promise<void> {
  for (let i = 0; i < rows.length; i += INSERT_BATCH) {
    await db.insert(dictionaryEntries).values(rows.slice(i, i + INSERT_BATCH))
  }
}

/** Lets a failed or cancelled dictionary import start clean. */
export async function clearDictionary(db: Db, lang: string): Promise<void> {
  await db.delete(dictionaryEntries).where(eq(dictionaryEntries.lang, lang))
}

/** `norm` is the normalised headword. */
export async function lookup(db: Db, lang: string, norm: string, limit: number): Promise<DictionaryRow[]> {
  return db.select().from(dictionaryEntries)
    .where(and(eq(dictionaryEntries.lang, lang), eq(dictionaryEntries.norm, norm)))
    .orderBy(asc(dictionaryEntries.word), asc(dictionaryEntries.id)).limit(limit)
}
