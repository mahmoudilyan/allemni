import { describe, expect, it } from 'vitest'
import { LOCALES } from '../i18n/locales'
import { AHMET, LALE, parsePresetGurus, PRESET_GURUS, type PresetGuru } from './presets'
import { skillById } from './skills'

/** The value, or a failed test when it is missing. */
function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('missing')
  return v
}

const clone = (): PresetGuru[] => structuredClone([...PRESET_GURUS])

describe('preset Gurus', () => {
  it('parses the shipped file: Ahmet, Lale, Deniz, Kerem, Selin, version 1, unique ids', () => {
    expect(PRESET_GURUS.map((g) => g.id)).toEqual([AHMET, LALE, 'deniz', 'kerem', 'selin'])
    expect(new Set(PRESET_GURUS.map((g) => g.id)).size).toBe(PRESET_GURUS.length)
    expect(PRESET_GURUS.every((g) => g.version === 1)).toBe(true)
  })

  it('every preset has exactly one method skill, every skill is in the catalogue as that kind', () => {
    for (const g of PRESET_GURUS) {
      expect(g.skills.filter((s) => s.kind === 'method')).toHaveLength(1)
      for (const s of g.skills) expect(skillById(s.id)?.kind).toBe(s.kind)
    }
  })

  it('every text has every locale', () => {
    for (const g of PRESET_GURUS) {
      for (const text of [g.role, g.blurb, g.personality]) {
        for (const l of LOCALES) expect(text[l]?.trim()).toBeTruthy()
      }
    }
  })

  it('Ahmet is the Turkish teacher the plan describes', () => {
    expect(PRESET_GURUS[0]).toMatchObject({
      id: 'ahmet', name: 'Ahmet', face: 'A', color: 'a', speaks: ['tr'], explainsIn: ['en', 'ar'], correction: 'gentle',
      role: { en: 'Turkish language teacher' },
      skills: [{ id: 'cefr-method', kind: 'method' }, { id: 'role-play', kind: 'helper' }, { id: 'pronunciation', kind: 'helper' }, { id: 'placement', kind: 'helper' }],
    })
    expect(PRESET_GURUS[0]?.sources.map((s) => s.kind).sort()).toEqual(['book', 'book', 'mcp', 'mcp', 'youtube_library', 'youtube_library', 'youtube_library'])
  })

  it('Selin speaks Arabic and English; Deniz and Kerem English; Lale every plan language', () => {
    expect(PRESET_GURUS.map((g) => [g.id, g.speaks, g.correction])).toEqual([
      ['ahmet', ['tr'], 'gentle'], ['lale', ['tr', 'en', 'ar', 'de', 'es', 'fr'], 'gentle'],
      ['deniz', ['en'], 'every'], ['kerem', ['en'], 'gentle'], ['selin', ['ar', 'en'], 'every'],
    ])
  })

  it('Lale is the language teacher for every plan language, with the CEFR method and no sources', () => {
    expect(PRESET_GURUS[1]).toMatchObject({
      id: 'lale', name: 'Lale', face: 'L', color: 'b', version: 1, explainsIn: ['en', 'ar'], correction: 'gentle',
      role: { en: 'Language teacher' },
      skills: [{ id: 'cefr-method', kind: 'method' }, { id: 'role-play', kind: 'helper' }, { id: 'pronunciation', kind: 'helper' }, { id: 'placement', kind: 'helper' }],
      sources: [],
    })
  })

  it('refuses a preset with two method skills', () => {
    const list = clone()
    list[0] = { ...must(list[0]), skills: [{ id: 'cefr-method', kind: 'method' }, { id: 'paper-method', kind: 'method' }] }
    expect(() => parsePresetGurus(list)).toThrow()
  })

  it('refuses an unknown skill, or a helper claimed as a method', () => {
    const unknown = clone()
    unknown[1] = { ...must(unknown[1]), skills: [{ id: 'project-method', kind: 'method' }, { id: 'karate' as never, kind: 'helper' }] }
    expect(() => parsePresetGurus(unknown)).toThrow()
    const wrongKind = clone()
    wrongKind[1] = { ...must(wrongKind[1]), skills: [{ id: 'role-play', kind: 'method' }] }
    expect(() => parsePresetGurus(wrongKind)).toThrow()
  })

  it('refuses a missing Arabic text, a repeated id, and Ahmet not first', () => {
    const noAr = clone()
    noAr[0] = { ...must(noAr[0]), role: { en: 'Teacher' } as never }
    expect(() => parsePresetGurus(noAr)).toThrow()
    expect(() => parsePresetGurus([...clone(), clone()[1]])).toThrow()
    expect(() => parsePresetGurus(clone().reverse())).toThrow()
  })
})
