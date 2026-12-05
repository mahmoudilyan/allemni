import { describe, expect, it } from 'vitest'
import { openDb } from '../client'
import { clearDictionary, insertDictionary, lookup, rankOf, upsertLexicon } from './lexicon'

const entry = (word: string, pos: string, glosses: string[]) => ({ lang: 'tr', word, norm: word, pos, glosses, forms: [] })

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('lexicon repo', { timeout: 30_000 }, () => {
  it('rankOf reads the latest rank for a word in its language only', async () => {
    const db = await openDb({})
    await upsertLexicon(db, 'tr', [{ word: 'ev', rank: 120 }, { word: 'bir', rank: 1 }])
    await upsertLexicon(db, 'tr', [{ word: 'ev', rank: 98 }])
    expect(await rankOf(db, 'tr', 'ev')).toBe(98)
    expect(await rankOf(db, 'de', 'ev')).toBeNull()
    expect(await rankOf(db, 'tr', 'yok')).toBeNull()
  })

  it('lookup returns entries for a normalised word, capped at limit; clearDictionary empties a language', async () => {
    const db = await openDb({})
    await insertDictionary(db, [entry('ev', 'noun', ['house', 'home']), entry('ev', 'verb', ['to hurry']), entry('kız', 'noun', ['girl'])])
    await insertDictionary(db, [{ ...entry('ev', 'noun', ['Haus']), lang: 'de' }])

    expect(await lookup(db, 'tr', 'ev', 5)).toEqual(expect.arrayContaining([
      expect.objectContaining({ pos: 'noun', glosses: ['house', 'home'] }),
      expect.objectContaining({ pos: 'verb', glosses: ['to hurry'] }),
    ]))
    expect(await lookup(db, 'tr', 'ev', 1)).toHaveLength(1)
    expect(await lookup(db, 'tr', 'kiz', 5)).toEqual([])

    await clearDictionary(db, 'tr')
    expect(await lookup(db, 'tr', 'kız', 5)).toEqual([])
    expect(await lookup(db, 'de', 'ev', 5)).toHaveLength(1)
  })
})
