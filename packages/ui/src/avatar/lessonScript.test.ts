import type { NewNodeDTO } from '@allemni/contract'
import { describe, expect, it } from 'vitest'
import { lessonScript, splitForSpeech } from './lessonScript'

const node: NewNodeDTO = {
  nodeId: 'tr.a1.phrase_set.introductions',
  title: { en: 'Introductions', ar: 'التعارف' },
  type: 'phrase_set',
  level: 'A1',
  verified: true,
  explanation: { text: 'Say your name with "Benim adım". Ask with "Adın ne?"', lang: 'en', fallback: false, source: 'node' },
  examples: [
    { target: 'Benim adım Ali.', gloss: { en: 'My name is Ali.' } },
    { target: 'Adın ne?', gloss: { en: 'What is your name?', ar: 'ما اسمك؟' } },
  ],
  items: [],
}

describe('lessonScript', () => {
  it('says the title and explanation, then each example and its meaning', () => {
    expect(lessonScript(node, 'en', 'tr')).toEqual([
      { text: 'Introductions', lang: 'en' },
      { text: 'Say your name with "Benim adım". Ask with "Adın ne?"', lang: 'en' },
      { text: 'Benim adım Ali.', lang: 'tr' },
      { text: 'My name is Ali.', lang: 'en' },
      { text: 'Adın ne?', lang: 'tr' },
      { text: 'What is your name?', lang: 'en' },
    ])
  })

  it('takes the learner’s language where there is one, and says the English fallback in English', () => {
    const lines = lessonScript(node, 'ar', 'tr')
    expect(lines[0]).toEqual({ text: 'التعارف', lang: 'ar' })
    expect(lines).toContainEqual({ text: 'ما اسمك؟', lang: 'ar' })
    expect(lines).toContainEqual({ text: 'My name is Ali.', lang: 'en' })
  })

  it('speaks only the first four examples', () => {
    const many = { ...node, explanation: null, examples: Array.from({ length: 6 }, (_, i) => ({ target: `t${i}`, gloss: {} })) }
    expect(lessonScript(many, 'en', 'tr').filter((l) => l.lang === 'tr')).toHaveLength(4)
  })
})

describe('splitForSpeech', () => {
  it('keeps sentences together up to the limit', () => {
    expect(splitForSpeech('One. Two. Three.', 10)).toEqual(['One. Two.', 'Three.'])
  })

  it('breaks an over-long sentence at a space', () => {
    expect(splitForSpeech('aaaa bbbb cccc dddd', 10)).toEqual(['aaaa bbbb', 'cccc dddd'])
  })

  it('splits at an Arabic question mark', () => {
    expect(splitForSpeech('ما اسمك؟ اسمي علي.', 10)).toEqual(['ما اسمك؟', 'اسمي علي.'])
  })
})
