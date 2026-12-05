import { CreateGuruInput, type GuruDTO } from '@allemni/contract'
import { PRESET_GURUS, skillById, type PresetGuru } from '@allemni/core'
import { describe, expect, test } from 'vitest'
import { FAKE_AHMET } from '../../../test/fakeApi'
import { draftReducer, emptyDraft, faceOptions, fromGuru, speaksOptions, stepErrors, toInput, type Draft } from './draft'

// A preset as getGuru returns it, in English.
function presetDTO(p: PresetGuru): GuruDTO {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    name: p.name,
    face: p.face,
    color: p.color,
    role: p.role.en,
    origin: 'preset',
    copyOf: null,
    blurb: p.blurb.en,
    personality: p.personality.en,
    speaks: p.speaks,
    explainsIn: p.explainsIn,
    correction: p.correction,
    skills: p.skills.map((s) => ({ ...s, name: skillById(s.id)?.name.en ?? s.id, line: '', active: true })),
    sources: p.sources,
    voice: null,
    plans: [],
    editable: false,
  }
}

const filled = (more: Partial<Draft> = {}): Draft => ({
  ...emptyDraft('en'),
  name: 'Nermin Teyze',
  role: 'Neighbour for everyday chat',
  ...more,
})

describe('draft', () => {
  test('a blank draft: Turkish, explained in the interface language, CEFR and role-play, the Settings voice', () => {
    expect(emptyDraft('en')).toMatchObject({
      name: '',
      face: 'A',
      color: 'a',
      role: '',
      personality: '',
      speaks: ['tr'],
      explainsIn: ['en'],
      correction: 'gentle',
      skills: [
        { id: 'cefr-method', kind: 'method' },
        { id: 'role-play', kind: 'helper' },
      ],
      voice: null,
    })
    expect(emptyDraft('ar')).toMatchObject({ face: 'ا', explainsIn: ['ar'] })
  })

  test.each(PRESET_GURUS.map((p) => [p.id, p] as const))('toInput(fromGuru(%s)) round-trips and is a valid createGuru input', (_, preset) => {
    const guru = { ...presetDTO(preset), voice: { provider: 'google' as const, voiceName: 'tr-TR-Wavenet-B' } }
    const input = toInput(fromGuru(guru))
    expect(input).toEqual({
      name: guru.name,
      face: guru.face,
      color: guru.color,
      role: guru.role,
      personality: guru.personality,
      speaks: guru.speaks,
      explainsIn: guru.explainsIn,
      correction: guru.correction,
      skills: preset.skills,
      voice: guru.voice,
    })
    expect(CreateGuruInput.safeParse(input).success).toBe(true)
  })

  test('toInput trims the text and puts the method skill first', () => {
    const draft = filled({ name: '  Nermin Teyze ', skills: [{ id: 'role-play', kind: 'helper' }, { id: 'cefr-method', kind: 'method' }] })
    expect(toInput(draft)).toMatchObject({ name: 'Nermin Teyze', skills: [{ id: 'cefr-method' }, { id: 'role-play' }] })
  })

  test('stepErrors: Who needs a name, Calling a role and at most 600 characters, Craft one method', () => {
    expect(stepErrors(emptyDraft('en'), 'who')).toEqual([{ field: 'name', message: 'nameRequired' }])
    expect(stepErrors(filled({ name: '   ' }), 'who')).toEqual([{ field: 'name', message: 'nameRequired' }])
    expect(stepErrors(filled(), 'who')).toEqual([])
    expect(stepErrors(filled({ role: '' }), 'calling')).toEqual([{ field: 'role', message: 'roleRequired' }])
    expect(stepErrors(filled({ personality: 'a'.repeat(601) }), 'calling')).toEqual([{ field: 'personality', message: 'personalityLong' }])
    expect(stepErrors(filled({ personality: 'a'.repeat(600) }), 'calling')).toEqual([])
    expect(stepErrors(filled({ skills: [{ id: 'role-play', kind: 'helper' }] }), 'craft')).toEqual([{ field: 'skills', message: 'methodRequired' }])
    expect(stepErrors(filled(), 'craft')).toEqual([])
    for (const step of ['sources', 'voice', 'meet'] as const) expect(stepErrors(emptyDraft('en'), step)).toEqual([])
  })

  test('the face follows the name until one is picked', () => {
    let draft = draftReducer(emptyDraft('en'), { type: 'name', name: 'Nermin Teyze' })
    expect(draft.face).toBe('N')
    draft = draftReducer(draft, { type: 'face', face: 'K' })
    draft = draftReducer(draft, { type: 'name', name: 'Selma' })
    expect(draft.face).toBe('K')
    expect(draftReducer(emptyDraft('en'), { type: 'name', name: '1 two' }).face).toBe('A')
  })

  test('faces: the name’s first letter, then the script’s letters, eight in all', () => {
    expect(faceOptions('Nermin', 'N', 'en')).toEqual(['N', 'A', 'D', 'K', 'S', 'Ç', 'Ö', 'Ş'])
    expect(faceOptions('', 'A', 'en')).toEqual(['A', 'N', 'D', 'K', 'S', 'Ç', 'Ö', 'Ş'])
    expect(faceOptions('', 'ا', 'ar')).toEqual(['ا', 'ن', 'د', 'ك', 'س', 'م', 'ل', 'ر'])
    expect(faceOptions('Zeynep', 'Z', 'en')).toHaveLength(8)
    expect(faceOptions('', 'Ğ', 'en')[0]).toBe('Ğ')
  })

  test('starting from a preset fills Calling, Craft and Voice and keeps the name and face', () => {
    const start = filled({ face: 'N', faceChosen: true })
    const draft = draftReducer(start, { type: 'startFrom', guru: { ...FAKE_AHMET, voice: { provider: 'mac' } }, locale: 'en' })
    expect(draft).toMatchObject({
      name: 'Nermin Teyze',
      face: 'N',
      role: FAKE_AHMET.role,
      personality: FAKE_AHMET.personality,
      explainsIn: ['en', 'ar'],
      voice: { provider: 'mac' },
    })
    expect(draft.skills.map((s) => s.id)).toEqual(['cefr-method', 'role-play', 'pronunciation', 'placement'])
    const blank = draftReducer(draft, { type: 'startFrom', guru: null, locale: 'en' })
    expect(blank).toMatchObject({ name: 'Nermin Teyze', face: 'N', role: '', personality: '', voice: null })
  })

  test('one method, up to five helpers', () => {
    let draft = draftReducer(filled(), { type: 'method', id: 'project-method' })
    expect(draft.skills.filter((s) => s.kind === 'method').map((s) => s.id)).toEqual(['project-method'])
    for (const id of ['pronunciation', 'placement', 'code-review', 'system-design', 'agent-labs'] as const) draft = draftReducer(draft, { type: 'helper', id })
    expect(draft.skills.filter((s) => s.kind === 'helper').map((s) => s.id)).toEqual(['role-play', 'pronunciation', 'placement', 'code-review', 'system-design'])
    draft = draftReducer(draft, { type: 'helper', id: 'role-play' })
    expect(draft.skills.some((s) => s.id === 'role-play')).toBe(false)
    draft = draftReducer(draft, { type: 'helper', id: 'eval-design' })
    draft = draftReducer(draft, { type: 'helper', id: 'timed-practice' })
    expect(draft.skills.some((s) => s.id === 'eval-design')).toBe(true)
    expect(draft.skills.some((s) => s.id === 'timed-practice')).toBe(false)
  })

  test('Speaks offers the language alone and with explanations in the interface languages other than itself', () => {
    expect(speaksOptions('tr').map((o) => o.explainsIn)).toEqual([[], ['en'], ['ar'], ['en', 'ar']])
    expect(speaksOptions('en').map((o) => o.explainsIn)).toEqual([[], ['ar']])
    let draft = draftReducer(filled(), { type: 'teaches', language: 'en' })
    expect(draft).toMatchObject({ speaks: ['en'], explainsIn: [] })
    draft = draftReducer(filled({ explainsIn: ['ar'] }), { type: 'teaches', language: 'de' })
    expect(draft).toMatchObject({ speaks: ['de'], explainsIn: ['ar'] })
  })
})
