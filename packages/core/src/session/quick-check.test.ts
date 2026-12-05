import { describe, expect, test } from 'vitest'
import type { LearnText } from '../graph/schema'
import { quickChecks } from './quick-check'

const text = (target: string, en: string): LearnText => ({ target, gloss: { en } })
const ITEMS = [text('ev', 'house'), text('okul', 'school'), text('kitap', 'book'), text('çay', 'tea')]

describe('quickChecks', () => {
  test('a guess and a recall on two different entries, each answer among its options', () => {
    const checks = quickChecks({ items: ITEMS, examples: [] }, 'tr.a1.x')
    if (!checks) throw new Error('expected checks')
    const { entries, guess, recall } = checks
    expect(entries).toEqual(ITEMS)
    expect(guess.prompt).not.toBe(recall.prompt)
    for (const check of [guess, recall]) {
      expect(check.options).toHaveLength(3)
      expect(new Set(check.options).size).toBe(3)
      expect(check.options[check.answer]).toBe(check.prompt)
    }
  })

  test('is the same for the same seed', () => {
    expect(quickChecks({ items: ITEMS, examples: [] }, 'a')).toEqual(quickChecks({ items: ITEMS, examples: [] }, 'a'))
  })

  test('falls back to examples, and needs two distinct entries', () => {
    const examples = [text('Evdeyim.', 'I am at home.'), text('Okuldayım.', 'I am at school.')]
    const checks = quickChecks({ items: [text('ev', 'house')], examples }, 's')
    expect(checks?.entries).toEqual(examples)
    expect(checks?.guess.options).toHaveLength(2)
    expect(quickChecks({ items: [text('ev', 'house')], examples: [] }, 's')).toBeNull()
    expect(quickChecks({ items: [text('ev', 'house'), text('ev', 'home')], examples: [] }, 's')).toBeNull()
    expect(quickChecks({ items: [text('ev', 'house'), text('yuva', 'house')], examples: [] }, 's')).toBeNull()
    expect(quickChecks({ items: [], examples: [] }, 's')).toBeNull()
  })
})
