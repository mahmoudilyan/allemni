import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import seed from '../../seed/tr-cefr.v1.json' with { type: 'json' }
import { languagePrefix, NODE_ID_PATTERN, nodeIdOf, slugify, topicPrefix } from './ids'

describe('NODE_ID_PATTERN', () => {
  it('still matches every seed id', () => {
    const ids = seed.nodes.map((n) => n.id)
    expect(ids.length).toBeGreaterThan(300)
    expect(ids.filter((id) => !NODE_ID_PATTERN.test(id))).toEqual([])
  })

  it('takes a topic prefix of up to 8 characters, lowercase, starting with a letter', () => {
    expect(NODE_ID_PATTERN.test('t3k9qz.core.concept.goroutines')).toBe(true)
    expect(NODE_ID_PATTERN.test('de.a1.grammar.articles')).toBe(true)
    expect(NODE_ID_PATTERN.test('T1.a.b.c')).toBe(false)
    expect(NODE_ID_PATTERN.test('toolongprefix.a.b.c')).toBe(false)
    expect(NODE_ID_PATTERN.test('1abc.a.b.c')).toBe(false)
    expect(NODE_ID_PATTERN.test('t.a.b.c')).toBe(false)
  })
})

describe('slugify', () => {
  it('folds Turkish letters and joins words with dashes', () => {
    expect(slugify('Ünlü uyumu (ı/i)')).toBe('unlu-uyumu-i-i')
    expect(slugify('Çiçek, Şehir, Ağaç, Öğrenci, İstanbul')).toBe('cicek-sehir-agac-ogrenci-istanbul')
    expect(slugify('Café au lait')).toBe('cafe-au-lait')
  })

  it('caps at 40 characters without a trailing dash, and is x when nothing is left', () => {
    const long = slugify('word '.repeat(20))
    expect(long.length).toBeLessThanOrEqual(40)
    expect(long.endsWith('-')).toBe(false)
    expect(slugify('')).toBe('x')
    expect(slugify('!!! ؟؟')).toBe('x')
  })
})

describe('node ids', () => {
  it('nodeIdOf lowercases the level and matches the pattern', () => {
    const id = nodeIdOf('de', 'A1', 'grammar', 'articles')
    expect(id).toBe('de.a1.grammar.articles')
    expect(NODE_ID_PATTERN.test(id)).toBe(true)
    expect(NODE_ID_PATTERN.test(nodeIdOf(topicPrefix('g'), 'core', 'fact_set', slugify('Go channels')))).toBe(true)
  })

  it('topicPrefix is t + the first 5 base-36 characters of the id’s sha-256, so it is stable', () => {
    const id = '0b6f6a39-4f7e-4a55-9a43-2f4b0c1f3e11'
    const expected = 't' + BigInt('0x' + createHash('sha256').update(id).digest('hex')).toString(36).slice(0, 5)
    expect(topicPrefix(id)).toBe(expected)
    expect(topicPrefix(id)).toBe(topicPrefix(id))
    expect(topicPrefix(id)).toHaveLength(6)
    expect(topicPrefix('another')).not.toBe(topicPrefix(id))
    expect(topicPrefix('')).toHaveLength(6)
  })

  it('languagePrefix is the language code', () => {
    expect(languagePrefix('de')).toBe('de')
  })
})
