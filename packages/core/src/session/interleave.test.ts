import { describe, expect, test } from 'vitest'
import { canProduce, interleaveByTopic, productionMatches, reviewMode, seededRandom } from './interleave'

type Item = { id: string; topic: string }

function items(counts: Record<string, number>): Item[] {
  return Object.entries(counts).flatMap(([topic, n]) => Array.from({ length: n }, (_, i) => ({ id: `${topic}${i}`, topic })))
}

function repeats(list: Item[]): number {
  return list.slice(1).filter((item, i) => item.topic === list[i]?.topic).length
}

describe('seededRandom', () => {
  test('the same seed gives the same sequence, another seed another', () => {
    const a = seededRandom('session-1')
    const b = seededRandom('session-1')
    const c = seededRandom('session-2')
    const first = [a(), a(), a()]
    expect([b(), b(), b()]).toEqual(first)
    expect([c(), c(), c()]).not.toEqual(first)
    expect(first.every((x) => x >= 0 && x < 1)).toBe(true)
  })
})

describe('interleaveByTopic', () => {
  test('keeps every item once, and each topic in its own order', () => {
    const input = items({ a: 4, b: 3, c: 2 })
    const out = interleaveByTopic(input, (i) => i.topic, 'seed')
    expect([...out].sort((x, y) => x.id.localeCompare(y.id))).toEqual([...input].sort((x, y) => x.id.localeCompare(y.id)))
    for (const topic of ['a', 'b', 'c']) {
      expect(out.filter((i) => i.topic === topic)).toEqual(input.filter((i) => i.topic === topic))
    }
  })

  test('never puts one topic twice in a row when it can be avoided', () => {
    for (let s = 0; s < 50; s++) {
      expect(repeats(interleaveByTopic(items({ a: 5, b: 4, c: 1 }), (i) => i.topic, `s${s}`))).toBe(0)
      expect(repeats(interleaveByTopic(items({ a: 6, b: 5 }), (i) => i.topic, `s${s}`))).toBe(0)
      expect(repeats(interleaveByTopic(items({ a: 3, b: 3, c: 3, d: 3 }), (i) => i.topic, `s${s}`))).toBe(0)
    }
  })

  test('when one topic outnumbers the rest, repeats are as few as possible', () => {
    const out = interleaveByTopic(items({ a: 6, b: 2 }), (i) => i.topic, 'x')
    // Two b's split six a's into at most three runs: at least 6 - 3 = 3 repeats.
    expect(repeats(out)).toBe(3)
  })

  test('is deterministic for a seed and mixes topics differently across seeds', () => {
    const input = items({ a: 3, b: 3, c: 3 })
    const one = interleaveByTopic(input, (i) => i.topic, 'one').map((i) => i.id)
    expect(interleaveByTopic(input, (i) => i.topic, 'one').map((i) => i.id)).toEqual(one)
    const others = new Set(Array.from({ length: 20 }, (_, s) => interleaveByTopic(input, (i) => i.topic, `k${s}`).map((i) => i.topic).join('')))
    expect(others.size).toBeGreaterThan(1)
  })

  test('the order the topics arrive in does not change the result', () => {
    const input = items({ a: 3, b: 2, c: 2 })
    const ids = (list: Item[]) => interleaveByTopic(list, (i) => i.topic, 'seed').map((i) => i.id)
    expect(ids([...input.filter((i) => i.topic === 'c'), ...input.filter((i) => i.topic !== 'c')])).toEqual(ids(input))
  })

  test('a single topic keeps its order', () => {
    const input = items({ a: 4 })
    expect(interleaveByTopic(input, (i) => i.topic, 'seed')).toEqual(input)
  })
})

describe('reviewMode', () => {
  const always = () => 0
  const never = () => 0.99

  test('only a card past its first successful review is asked for production', () => {
    expect(reviewMode({ state: 'review', target: 'çay' }, always)).toBe('produce')
    expect(reviewMode({ state: 'review', target: 'çay' }, never)).toBe('recall')
    for (const state of ['new', 'learning', 'relearning'] as const) {
      expect(reviewMode({ state, target: 'çay' }, always)).toBe('recall')
    }
  })

  test('a long or symbolic target stays recognition', () => {
    expect(reviewMode({ state: 'review', target: 'Bu akşam sinemaya gitmek ister misin?' }, always)).toBe('recall')
    expect(reviewMode({ state: 'review', target: 'ev → evler' }, always)).toBe('recall')
  })
})

describe('canProduce and productionMatches', () => {
  test('short words and phrases can be produced', () => {
    expect(canProduce('çay')).toBe(true)
    expect(canProduce('ılık / ilik')).toBe(true)
    expect(canProduce('iyi akşamlar')).toBe(true)
    expect(canProduce('')).toBe(false)
    expect(canProduce('-lar')).toBe(false)
  })

  test('any listed alternative matches, glosses in brackets are ignored', () => {
    expect(productionMatches('ilik', 'ılık / ilik', 'tr')).toBe(true)
    expect(productionMatches('  ILIK ', 'ılık / ilik', 'tr')).toBe(true)
    expect(productionMatches('kitap', 'kitap (كتاب)', 'tr')).toBe(true)
    expect(productionMatches('kitaplar', 'kitap', 'tr')).toBe(false)
    expect(productionMatches('', 'kitap', 'tr')).toBe(false)
  })
})
