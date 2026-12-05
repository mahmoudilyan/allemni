import { describe, expect, test } from 'vitest'
import { GetWatchFeedInput, INPUT_SCHEMAS, METHODS, PHONE_METHODS } from './index'

describe('watch methods', () => {
  test('the feed and the phrase of the day are on the Mac and the phone', () => {
    for (const m of ['getWatchFeed', 'getPhraseOfTheDay'] as const) {
      expect(METHODS).toContain(m)
      expect(PHONE_METHODS).toContain(m)
    }
    expect(INPUT_SCHEMAS.getPhraseOfTheDay.safeParse(undefined).success).toBe(true)
  })

  test('the feed filters by level and topic and pages by an opaque cursor, at most 12 at a time', () => {
    expect(GetWatchFeedInput.parse({})).toEqual({ limit: 12 })
    expect(GetWatchFeedInput.safeParse({ level: 'A1', nodeId: 'tr.a1.vocab.ev', cursor: '12', limit: 6 }).success).toBe(true)
    expect(GetWatchFeedInput.safeParse({ limit: 13 }).success).toBe(false)
    expect(GetWatchFeedInput.safeParse({ cursor: 'abc' }).success).toBe(false)
    expect(GetWatchFeedInput.safeParse({ level: '' }).success).toBe(false)
  })
})
