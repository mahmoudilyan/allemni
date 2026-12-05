import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { answersMatch, normalizeAnswer, normalizeTr, prefixQuery } from './normalize'

describe('answersMatch', () => {
  it("answersMatch('İstanbul','istanbul','tr') === true", () => {
    expect(answersMatch('İstanbul', 'istanbul', 'tr')).toBe(true)
  })

  // Plan literal was 'ISIK'; Turkish lowercasing gives 'ısık', which can never equal 'ışık'
  // without folding ş→s. The casing rule under test is dotless I, so the input keeps the Ş.
  it("answersMatch('IŞIK','ışık','tr') === true", () => {
    expect(answersMatch('IŞIK', 'ışık', 'tr')).toBe(true)
  })

  it("answersMatch('IŞIK','ışık','en') === false", () => {
    expect(answersMatch('IŞIK', 'ışık', 'en')).toBe(false)
  })

  it('strips trailing ?!. and extra spaces', () => {
    expect(normalizeAnswer('  Nasılsın   bugün?! ', 'tr')).toBe('nasılsın bugün')
    expect(answersMatch('Merhaba.', 'merhaba', 'tr')).toBe(true)
  })

  it('NFC: decomposed ç equals composed ç', () => {
    expect(answersMatch('çok', 'çok', 'tr')).toBe(true)
  })
})

describe('normalizeTr', () => {
  it('Turkish casing: İ becomes i', () => {
    expect(normalizeTr('İSTANBUL')).toBe('istanbul')
    expect(normalizeTr('İstanbul')).toBe(normalizeTr('istanbul'))
  })

  it('keeps ı and i distinct', () => {
    expect(normalizeTr('KIZ')).toBe('kız')
    expect(normalizeTr('KIZ')).not.toBe(normalizeTr('kiz'))
  })

  it("keeps in-word apostrophes, drops other punctuation, collapses whitespace", () => {
    expect(normalizeTr("  İstanbul'da,   hava  güzel!  ")).toBe("istanbul'da hava güzel")
    expect(normalizeTr('İstanbul’da')).toBe("istanbul'da")
    expect(normalizeTr("'alıntı' — (test)")).toBe('alıntı test')
  })

  it('NFC: decomposed ç equals composed ç', () => {
    expect(normalizeTr('çok')).toBe('çok')
  })
})

describe('prefixQuery', () => {
  it('prefix-matches each word, in order', () => {
    expect(prefixQuery('ev')).toBe('ev:*')
    expect(prefixQuery('iyi günler')).toBe('iyi:* <-> günler:*')
  })

  it('an upper-case I in the query may mean ı or i, so both are searched', () => {
    expect(prefixQuery('ISTANBUL')).toBe('(ıstanbul:* | istanbul:*)')
    expect(prefixQuery('kız')).toBe('kız:*')
  })

  it('throws RangeError when nothing searchable is left', () => {
    expect(() => prefixQuery(" ' | ! ")).toThrow(RangeError)
  })

  describe('against Postgres full-text search', () => {
    let db: PGlite
    beforeAll(async () => {
      db = new PGlite()
    })
    afterAll(async () => {
      await db.close()
    })

    async function matches(text: string, phrase: string): Promise<boolean> {
      const { rows } = await db.query<{ hit: boolean }>(
        "select to_tsvector('simple', $1) @@ to_tsquery('simple', $2) as hit",
        [normalizeTr(text), prefixQuery(phrase)],
      )
      return rows[0]?.hit === true
    }

    it('hostile input never produces a tsquery syntax error', async () => {
      for (const phrase of ["a' | b", "it's (a) test & !no", 'x:* <-> y', "o'''", 'a\\b "c" ; --d']) {
        await expect(db.query("select to_tsquery('simple', $1)", [prefixQuery(phrase)])).resolves.toBeDefined()
      }
    })

    it('ev finds word forms', async () => {
      expect(await matches('Evde kimse yok', 'ev')).toBe(true)
      expect(await matches('Bu evler çok eski', 'ev')).toBe(true)
      expect(await matches('Bugün hava güzel', 'ev')).toBe(false)
    })

    it('İstanbul in any case, and with a suffix after the apostrophe', async () => {
      for (const q of ['İstanbul', 'istanbul', 'ISTANBUL', "istanbul'da"]) {
        expect(await matches("İstanbul'da yaşıyorum", q)).toBe(true)
      }
    })

    it('ı and i stay distinct', async () => {
      expect(await matches('Kız okula gitti', 'kiz')).toBe(false)
      expect(await matches('Kiz okula gitti', 'kız')).toBe(false)
      expect(await matches('Kız okula gitti', 'KIZ')).toBe(true)
    })

    it('keeps phrase order', async () => {
      expect(await matches('iyi günler dilerim', 'iyi gün')).toBe(true)
      expect(await matches('günler iyi geçti', 'iyi gün')).toBe(false)
    })
  })
})
