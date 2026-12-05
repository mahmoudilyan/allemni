const TRAILING_PUNCTUATION = /[.?!…]+$/u

export function normalizeAnswer(s: string, language: string): string {
  return s
    .normalize('NFC')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(TRAILING_PUNCTUATION, '')
    .trim()
    .toLocaleLowerCase(language)
}

export function answersMatch(given: string, expected: string, language: string): boolean {
  return normalizeAnswer(given, language) === normalizeAnswer(expected, language)
}

const APOSTROPHES = /[’ʼ`´]/gu
const NOT_WORD = /[^\p{L}\p{N}\p{M}']+/gu
const LOOSE_APOSTROPHE = /(?<![\p{L}\p{N}\p{M}])'|'(?![\p{L}\p{N}\p{M}])/gu

/** Search form of Turkish text: `İstanbul'da, KIZ!` → `istanbul'da kız`. */
export function normalizeTr(s: string): string {
  return s
    .normalize('NFC')
    .toLocaleLowerCase('tr')
    .replace(APOSTROPHES, "'")
    .replace(NOT_WORD, ' ')
    .replace(LOOSE_APOSTROPHE, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
}

/**
 * A `to_tsquery('simple', …)` phrase where every word is a prefix, so suffixes match.
 * Postgres' parser splits `istanbul'da` into `istanbul` and `da`, so the query does too.
 * A typed capital I is ambiguous (ı in Turkish, i on most keyboards), so both are searched.
 */
export function prefixQuery(phrase: string): string {
  const turkish = tokens(normalizeTr(phrase))
  const dotted = tokens(normalizeTr(phrase.replace(/I/gu, 'i')))
  if (turkish.length === 0) throw new RangeError(`nothing searchable in ${JSON.stringify(phrase)}`)
  return turkish
    .map((t, i) => (t === dotted[i] ? `${t}:*` : `(${t}:* | ${dotted[i]}:*)`))
    .join(' <-> ')
}

function tokens(normalized: string): string[] {
  return normalized.split(/[\s']+/u).filter(Boolean)
}
