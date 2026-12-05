import { describe, expect, it } from 'vitest'
import { validateNote } from './notes'

describe('validateNote', () => {
  it('accepts a verb-led, hedged fact', () => {
    expect(validateNote('Prefers grammar explained with Arabic comparisons', 'en')).toEqual({
      ok: true,
      text: 'Prefers grammar explained with Arabic comparisons',
    })
  })

  it('returns the cleaned text', () => {
    expect(validateNote('  Mixes up\n dative   and locative ', 'en')).toEqual({ ok: true, text: 'Mixes up dative and locative' })
  })

  it('rejects an empty note', () => {
    expect(validateNote(' \n\u0000 ', 'en')).toEqual({ ok: false, reason: 'empty' })
  })

  it('rejects a note over 240 characters', () => {
    expect(validateNote('a'.repeat(240), 'en')).toMatchObject({ ok: true })
    expect(validateNote('a'.repeat(241), 'en')).toEqual({ ok: false, reason: 'too_long' })
  })

  it.each(['mastered', 'Expert', 'FLUENT', 'always', 'never', 'fully', 'perfect'])('rejects the English absolute %s', (word) => {
    expect(validateNote(`Learner ${word} in this topic`, 'en')).toEqual({ ok: false, reason: 'absolute_claim' })
  })

  it('matches English absolutes as whole words only', () => {
    expect(validateNote('Reads the perfectly regular verbs aloud', 'en')).toMatchObject({ ok: true })
    expect(validateNote('Struggles with nevertheless', 'en')).toMatchObject({ ok: true })
  })

  it.each(['يتقن', 'خبير', 'متمكن', 'دائمًا', 'أبدًا', 'تمامًا'])('rejects the Arabic absolute %s', (word) => {
    expect(validateNote(`المتعلم ${word} في هذا الموضوع`, 'ar')).toEqual({ ok: false, reason: 'absolute_claim' })
  })

  it('matches Arabic absolutes written without tanwin', () => {
    expect(validateNote('يخطئ دائما في حالة المفعول', 'ar')).toEqual({ ok: false, reason: 'absolute_claim' })
  })

  it('accepts a hedged Arabic note', () => {
    expect(validateNote('يفضّل شرح القواعد بمقارنات عربية', 'ar')).toMatchObject({ ok: true })
  })
})
