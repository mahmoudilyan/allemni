import type { Locale } from '@allemni/core'
import { cleanText } from './context'

export const NOTE_MAX = 240

// From DeepTutor's memory rules: notes are hedged observations, never absolute claims.
const ABSOLUTES: Record<Locale, string[]> = {
  en: ['mastered', 'expert', 'fluent', 'always', 'never', 'fully', 'perfect'],
  ar: ['يتقن', 'خبير', 'متمكن', 'دائمًا', 'أبدًا', 'تمامًا'],
}

// Learners often omit tanwin and other harakat, so match with them removed.
const ARABIC_MARKS = /[ً-ٰٟ]/gu
const stripMarks = (s: string) => s.replace(ARABIC_MARKS, '')

const absolutePattern = Object.fromEntries(
  Object.entries(ABSOLUTES).map(([locale, words]) => [
    locale,
    new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${words.map(stripMarks).join('|')})(?![\\p{L}\\p{M}\\p{N}])`, 'iu'),
  ]),
) as Record<Locale, RegExp>

export function validateNote(
  text: string,
  locale: Locale,
): { ok: true; text: string } | { ok: false; reason: 'too_long' | 'empty' | 'absolute_claim' } {
  const clean = cleanText(text)
  if (clean === '') return { ok: false, reason: 'empty' }
  if ([...clean].length > NOTE_MAX) return { ok: false, reason: 'too_long' }
  if (absolutePattern[locale].test(stripMarks(clean))) return { ok: false, reason: 'absolute_claim' }
  return { ok: true, text: clean }
}
