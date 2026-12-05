import { describe, expect, test } from 'vitest'
import {
  AddWebPageInput,
  AddYouTubeInput,
  FindClipsInput,
  FindSentencesInput,
  FreeSourceIdInput,
  INPUT_SCHEMAS,
  LookupWordInput,
  PHONE_METHODS,
  SearchLibraryInput,
  SearchMemoryInput,
} from './index'

describe('library input schemas', () => {
  test('searchLibrary takes 1-200 characters and at most 20 hits', () => {
    expect(SearchLibraryInput.safeParse({ query: 'ev', limit: 20 }).success).toBe(true)
    expect(SearchLibraryInput.safeParse({ query: 'ev' }).success).toBe(true)
    expect(SearchLibraryInput.safeParse({ query: 'a'.repeat(201) }).success).toBe(false)
    expect(SearchLibraryInput.safeParse({ query: 'ev', limit: 21 }).success).toBe(false)
    expect(SearchLibraryInput.safeParse({ query: '' }).success).toBe(false)
    expect(SearchMemoryInput.safeParse({ query: 'a'.repeat(201) }).success).toBe(false)
  })

  test('phrase and word lookups are bounded', () => {
    expect(FindClipsInput.safeParse({ phrase: 'evde', limit: 5 }).success).toBe(true)
    expect(FindClipsInput.safeParse({ phrase: 'evde', limit: 6 }).success).toBe(false)
    expect(FindClipsInput.safeParse({ phrase: 'a'.repeat(81) }).success).toBe(false)
    expect(FindSentencesInput.safeParse({ phrase: 'evde', limit: 10 }).success).toBe(true)
    expect(FindSentencesInput.safeParse({ phrase: 'evde', limit: 11 }).success).toBe(false)
    expect(LookupWordInput.safeParse({ word: 'ev' }).success).toBe(true)
    expect(LookupWordInput.safeParse({ word: 'a'.repeat(61) }).success).toBe(false)
  })

  test.each(['file:///etc/passwd', 'javascript:alert(1)', 'ftp://example.com/a', 'not a url'])('addWebPage rejects %s', (url) => {
    expect(AddWebPageInput.safeParse({ url }).success).toBe(false)
  })

  test('addWebPage takes http and https pages', () => {
    expect(AddWebPageInput.safeParse({ url: 'https://tr.wikipedia.org/wiki/Ev' }).success).toBe(true)
    expect(AddWebPageInput.safeParse({ url: 'http://example.com/' }).success).toBe(true)
  })

  test('addYouTube takes a YouTube url and an explicit auto-captions choice', () => {
    expect(AddYouTubeInput.safeParse({ url: 'https://www.youtube.com/@channel', autoCaptions: false }).success).toBe(true)
    expect(AddYouTubeInput.safeParse({ url: 'https://youtu.be/dQw4w9WgXcQ', autoCaptions: true }).success).toBe(true)
    expect(AddYouTubeInput.safeParse({ url: 'https://www.youtube.com/@channel' }).success).toBe(false)
    expect(AddYouTubeInput.safeParse({ url: 'https://example.com/watch?v=x', autoCaptions: true }).success).toBe(false)
    expect(AddYouTubeInput.safeParse({ url: '--exec=rm', autoCaptions: true }).success).toBe(false)
  })

  test('free sources are named, and Common Voice is not installable by id', () => {
    for (const id of ['tatoeba', 'frequency', 'wiktionary']) expect(FreeSourceIdInput.safeParse({ id }).success).toBe(true)
    expect(FreeSourceIdInput.safeParse({ id: 'common_voice' }).success).toBe(false)
    expect(INPUT_SCHEMAS.installFreeSource).toBe(FreeSourceIdInput)
  })
})

test('adding, removing and installing sources and the model stay on the Mac', () => {
  const desktopOnly = [
    'addFiles',
    'addWebPage',
    'addYouTube',
    'removeSource',
    'installFreeSource',
    'cancelFreeSource',
    'addCommonVoice',
    'downloadSearchModel',
    'cancelSearchModelDownload',
  ] as const
  for (const m of desktopOnly) expect(PHONE_METHODS).not.toContain(m)
  const phone = ['listSources', 'getFreeSources', 'searchLibrary', 'findClips', 'findSentences', 'lookupWord', 'getSearchModelStatus', 'getMemory', 'searchMemory'] as const
  for (const m of phone) expect(PHONE_METHODS).toContain(m)
})
