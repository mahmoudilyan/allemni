import { describe, expect, test } from 'vitest'
import channels from '@allemni/core/seed/youtube-channels.tr.json'
import { AddSuggestedChannelsInput, CreatePlanInput, PHONE_METHODS, SUGGESTED_CHANNELS, SuggestedChannels, suggestedFor } from './index'

describe('suggested YouTube channels', () => {
  test('the seed file validates: 4-6 channels, unique ids and urls, YouTube hosts only', () => {
    expect(SuggestedChannels.safeParse(channels).success).toBe(true)
    expect(SUGGESTED_CHANNELS.length).toBeGreaterThanOrEqual(4)
    expect(SUGGESTED_CHANNELS.length).toBeLessThanOrEqual(6)
    expect(new Set(SUGGESTED_CHANNELS.map((c) => c.url)).size).toBe(SUGGESTED_CHANNELS.length)
    for (const c of SUGGESTED_CHANNELS) expect(new URL(c.url).hostname).toBe('www.youtube.com')
  })

  test('a duplicate url, a host other than YouTube or a missing translation is refused', () => {
    const [first] = SUGGESTED_CHANNELS
    if (!first) throw new Error('no channels')
    const rest = SUGGESTED_CHANNELS.slice(1)
    expect(SuggestedChannels.safeParse([...rest, { ...first, id: 'copy' }, first]).success).toBe(false)
    expect(SuggestedChannels.safeParse([...rest, { ...first, url: 'https://example.com/@kanal' }]).success).toBe(false)
    expect(SuggestedChannels.safeParse([...rest, { ...first, why: { en: 'Slow stories.' } }]).success).toBe(false)
  })

  test('a level keeps the channels at or below it', () => {
    expect(suggestedFor(SUGGESTED_CHANNELS, 'A1').every((c) => c.level === 'A1')).toBe(true)
    expect(suggestedFor(SUGGESTED_CHANNELS, 'A2').map((c) => c.level)).not.toContain('B1')
    expect(suggestedFor(SUGGESTED_CHANNELS, 'C2')).toEqual(SUGGESTED_CHANNELS)
    expect(suggestedFor(SUGGESTED_CHANNELS, undefined)).toEqual(SUGGESTED_CHANNELS)
  })

  test('adding them is a Mac-only call with an optional level or one channel id', () => {
    expect(PHONE_METHODS).not.toContain('addSuggestedChannels')
    expect(AddSuggestedChannelsInput.safeParse(undefined).success).toBe(true)
    expect(AddSuggestedChannelsInput.safeParse({ level: 'A2' }).success).toBe(true)
    expect(AddSuggestedChannelsInput.safeParse({ level: 'Z9' }).success).toBe(false)
    expect(AddSuggestedChannelsInput.safeParse({ id: 'turkce-talks' }).success).toBe(true)
    expect(AddSuggestedChannelsInput.safeParse({ id: '../etc' }).success).toBe(false)
  })
})

describe('createPlan materials', () => {
  const base = { language: 'tr', explanationLocale: 'en', nativeLanguage: 'ar', targetLevel: 'A2', minutesPerDay: 20, start: { mode: 'new' } }

  test('both materials are on unless the learner turned them off', () => {
    expect(CreatePlanInput.parse(base).materials).toEqual({ native: true, clips: true })
    expect(CreatePlanInput.parse({ ...base, materials: { native: false, clips: true } }).materials).toEqual({ native: false, clips: true })
    expect(CreatePlanInput.safeParse({ ...base, materials: { native: 'yes', clips: true } }).success).toBe(false)
  })
})
