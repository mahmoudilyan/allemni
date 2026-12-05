import { describe, expect, it } from 'vitest'
import { gradeDeterministic } from './grade'
import type { Exercise } from './schema'

const nodeId = 'tr.a1.vocab_set.countries-jobs'

const cloze: Exercise = {
  id: 'c', nodeId, kind: 'cloze', prompt: '____ ve İngilizce biliyorum.', answers: ['Arapça'],
  hint: { en: 'I know Arabic and English.' }, sourceQuote: 'Arapça ve İngilizce biliyorum.',
}
const choose: Exercise = {
  id: 'h', nodeId, kind: 'choose', prompt: 'İngilizce', options: ['Arabic', 'English', 'Turkish', 'Syrian'], correct: 1,
  sourceQuote: 'İngilizce',
}
const translate: Exercise = {
  id: 't', nodeId, kind: 'translate', prompt: { en: 'I know English.' }, answers: ['İngilizce biliyorum.'],
  sourceQuote: 'İngilizce biliyorum.',
}
const reorder: Exercise = {
  id: 'r', nodeId, kind: 'reorder', tokens: ['biliyorum.', 'İngilizce'], answer: 'İngilizce biliyorum.',
  sourceQuote: 'İngilizce biliyorum.',
}

describe('gradeDeterministic', () => {
  it('translate: an accepted answer is correct, anything else needs the judge', () => {
    expect(gradeDeterministic(translate, 'ingilizce biliyorum', 'tr')).toBe('correct')
    expect(gradeDeterministic(translate, 'İngilizceyi biliyorum', 'tr')).toBe('needs_judge')
  })

  it('cloze matches any accepted answer with Turkish normalization', () => {
    expect(gradeDeterministic(cloze, '  ARAPÇA ', 'tr')).toBe('correct')
    expect(gradeDeterministic(cloze, 'Türkçe', 'tr')).toBe('incorrect')
  })

  it('Turkish dotted and dotless I fold the Turkish way', () => {
    expect(gradeDeterministic({ ...cloze, answers: ['ışık'] }, 'IŞIK', 'tr')).toBe('correct')
    expect(gradeDeterministic({ ...cloze, answers: ['ışık'] }, 'işik', 'tr')).toBe('incorrect')
  })

  it('choose grades the chosen option text', () => {
    expect(gradeDeterministic(choose, 'English', 'tr')).toBe('correct')
    expect(gradeDeterministic(choose, 'Arabic', 'tr')).toBe('incorrect')
  })

  it('reorder compares the rebuilt sentence', () => {
    expect(gradeDeterministic(reorder, 'İngilizce  biliyorum', 'tr')).toBe('correct')
    expect(gradeDeterministic(reorder, 'biliyorum İngilizce', 'tr')).toBe('incorrect')
  })

  it('only translate can ask for the judge', () => {
    for (const ex of [cloze, choose, reorder]) {
      for (const answer of ['', 'zzz', 'İngilizce biliyorum.']) {
        expect(gradeDeterministic(ex, answer, 'tr')).not.toBe('needs_judge')
      }
    }
  })
})
