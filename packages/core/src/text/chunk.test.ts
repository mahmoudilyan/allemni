import { describe, expect, it } from 'vitest'
import { chunkText } from './chunk'

const SENTENCES = [
  'Bugün hava çok güzel.',
  'Annem pazara gitti ve taze domates aldı!',
  'Sen de gelmek ister misin?',
  'Akşam yemeğinden sonra parkta yürüyüş yaptık…',
  'هل تتكلم التركية؟',
  'Kardeşim İstanbul’da üniversitede okuyor.',
]

function longText(chars: number): string {
  const out: string[] = []
  for (let i = 0; out.join(' ').length < chars; i++) out.push(SENTENCES[i % SENTENCES.length] ?? '')
  return out.join(' ')
}

describe('chunkText', () => {
  it('short text is one chunk', () => {
    expect(chunkText('Merhaba dünya.')).toEqual(['Merhaba dünya.'])
    expect(chunkText('   ')).toEqual([])
  })

  it('3,000 characters: chunks ≤ 920, overlapping tails, no split words', () => {
    const text = longText(3000)
    const chunks = chunkText(text)
    const words = new Set(text.split(/\s+/u))

    expect(chunks.length).toBeGreaterThan(3)
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(920)
      for (const w of c.split(/\s+/u)) expect(words).toContain(w)
    }
    for (let i = 1; i < chunks.length; i++) {
      const head = chunks[i]?.split(' ').slice(0, 3).join(' ')
      expect(chunks[i - 1]?.slice(-120)).toContain(head)
    }
    expect(chunks.at(-1)?.endsWith(text.slice(-30))).toBe(true)
  })

  it('splits on sentence ends where it can', () => {
    const chunks = chunkText(longText(1500), { target: 200, overlap: 0 })
    for (const c of chunks) expect(c).toMatch(/[.!?…؟]$/u)
  })

  it('a sentence longer than the target is split between words', () => {
    const sentence = Array.from({ length: 80 }, (_, i) => `kelime${i}`).join(' ') + '.'
    const chunks = chunkText(sentence, { target: 100, overlap: 20 })
    expect(chunks.length).toBeGreaterThan(5)
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(120)
      for (const w of c.split(' ')) expect(w).toMatch(/^kelime\d+\.?$/u)
    }
  })
})
