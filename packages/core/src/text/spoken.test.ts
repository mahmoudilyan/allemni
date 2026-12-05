import { describe, expect, it } from 'vitest'
import { compareSpoken } from './spoken'

describe('compareSpoken', () => {
  it('same words, different case and punctuation → 1', () => {
    const r = compareSpoken('Bugün hava çok güzel.', 'bugün hava çok güzel')
    expect(r.score).toBe(1)
    expect(r.words).toEqual([
      { text: 'Bugün', ok: true },
      { text: 'hava', ok: true },
      { text: 'çok', ok: true },
      { text: 'güzel.', ok: true },
    ])
  })

  it('a missing word is marked and lowers the score', () => {
    const r = compareSpoken('Bugün hava çok güzel', 'bugün hava güzel')
    expect(r.score).toBe(0.75)
    expect(r.words.find((w) => w.text === 'çok')?.ok).toBe(false)
  })

  it('one edit is forgiven only on words of 5+ characters', () => {
    expect(compareSpoken('güzel', 'gözel').score).toBe(1)
    expect(compareSpoken('çok', 'çak').score).toBe(0)
    expect(compareSpoken('güzel', 'gözal').score).toBe(0)
  })

  it('aligns in order: extra and swapped words do not count twice', () => {
    expect(compareSpoken('bir iki üç', 'şey bir şey iki şey üç').score).toBe(1)
    expect(compareSpoken('bir iki', 'iki bir').score).toBe(0.5)
  })

  it('nothing expected → score 0, no words', () => {
    expect(compareSpoken(' ... ', 'merhaba')).toEqual({ score: 0, words: [] })
  })
})
