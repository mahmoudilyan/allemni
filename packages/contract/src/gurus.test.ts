import { describe, expect, test } from 'vitest'
import {
  CopyGuruInput,
  CreateGuruInput,
  CreatePlanInput,
  GetMemoryInput,
  GreetGuruInput,
  GuruDraft,
  GuruFace,
  GuruIdInput,
  GuruSkillsInput,
  GuruVoiceInput,
  INPUT_SCHEMAS,
  METHODS,
  PHONE_METHODS,
  PreviewGuruVoiceInput,
  SetPlanGuruInput,
  UpdateGuruInput,
} from './index'

const ID = '00000000-0000-4000-8000-0000000000c1'

/** Prototype C's own Guru: a Kadıköy neighbour who only speaks Turkish. */
const nermin = {
  name: 'Nermin Teyze',
  face: 'N',
  color: 'a',
  role: 'Neighbour for everyday chat',
  personality: 'Chatty auntie from Kadıköy. Never switches to English.',
  speaks: ['tr'],
  explainsIn: [],
  correction: 'not_in_role_play',
  skills: [{ id: 'role-play', kind: 'helper' }, { id: 'cefr-method', kind: 'method' }],
  voice: { provider: 'google', voiceName: 'tr-TR-Wavenet-A' },
} as const

const GURU_METHODS = ['listGurus', 'getGuru', 'createGuru', 'updateGuru', 'copyGuru', 'deleteGuru', 'setPlanGuru', 'previewGuruVoice', 'greetGuru'] as const
const DESKTOP_ONLY = ['createGuru', 'updateGuru', 'copyGuru', 'deleteGuru', 'setPlanGuru', 'previewGuruVoice', 'greetGuru'] as const

describe('Guru methods', () => {
  test('all nine are methods with input schemas', () => {
    for (const m of GURU_METHODS) {
      expect(METHODS).toContain(m)
      expect(INPUT_SCHEMAS[m]).toBeDefined()
    }
  })

  test('the phone may read Gurus, never write them', () => {
    expect(PHONE_METHODS).toContain('listGurus')
    expect(PHONE_METHODS).toContain('getGuru')
    for (const m of DESKTOP_ONLY) expect(PHONE_METHODS).not.toContain(m)
  })
})

describe('GuruDraft', () => {
  test("accepts prototype C's Nermin Teyze", () => {
    expect(GuruDraft.parse(nermin)).toEqual(nermin)
    expect(CreateGuruInput.safeParse(nermin).success).toBe(true)
  })

  test.each([
    ['two method skills', { skills: [{ id: 'cefr-method', kind: 'method' }, { id: 'paper-method', kind: 'method' }] }],
    ['no method skill', { skills: [{ id: 'role-play', kind: 'helper' }] }],
    ['a helper given as the method', { skills: [{ id: 'role-play', kind: 'method' }] }],
    ['a repeated skill', { skills: [{ id: 'cefr-method', kind: 'method' }, { id: 'role-play', kind: 'helper' }, { id: 'role-play', kind: 'helper' }] }],
    ['an unknown skill', { skills: [{ id: 'cefr-method', kind: 'method' }, { id: 'karate', kind: 'helper' }] }],
    ['a two-letter face', { face: 'AB' }],
    ['a digit face', { face: '1' }],
    ['a 601-character personality', { personality: 'a'.repeat(601) }],
    ['no language spoken', { speaks: [] }],
    ['a Google voice name with a path', { voice: { provider: 'google', voiceName: '../x' } }],
    ['an ElevenLabs voice id with a slash', { voice: { provider: 'elevenlabs', voiceId: 'a/b' } }],
    ['a 41-character name', { name: 'a'.repeat(41) }],
    ['an empty role', { role: '  ' }],
    ['an unknown color', { color: 'e' }],
  ])('rejects %s', (_, over) => {
    expect(GuruDraft.safeParse({ ...nermin, ...over }).success).toBe(false)
  })

  // The face is the only picture a Guru has (no photo upload in Plan 13): one letter, so no markup or url gets in.
  test.each(['<', '<s>', '"', '&', '/', '', ' ', '😀', 'A\u202e', 'data:image/png;base64,AAAA', 'javascript:x', '<img src=x>'])(
    'face %j is refused',
    (face) => {
      expect(GuruFace.safeParse(face).success).toBe(false)
      expect(UpdateGuruInput.safeParse({ id: ID, face }).success).toBe(false)
    },
  )

  test.each(['Ş', 'ن', 'A'])('face %s passes', (face) => {
    expect(GuruFace.safeParse(face).success).toBe(true)
    expect(GuruDraft.safeParse({ ...nermin, face }).success).toBe(true)
  })

  test('a 600-character personality, no explanation language and a null voice pass', () => {
    expect(GuruDraft.safeParse({ ...nermin, personality: 'a'.repeat(600), explainsIn: [], voice: null }).success).toBe(true)
  })

  test('skills hold one to six', () => {
    expect(GuruSkillsInput.safeParse([]).success).toBe(false)
    const seven = [{ id: 'cefr-method', kind: 'method' }, ...['role-play', 'pronunciation', 'placement', 'code-review', 'system-design', 'agent-labs'].map((id) => ({ id, kind: 'helper' }))]
    expect(GuruSkillsInput.safeParse(seven).success).toBe(false)
    expect(GuruSkillsInput.safeParse(seven.slice(0, 6)).success).toBe(true)
  })
})

describe('Guru inputs', () => {
  test('a voice is Mac, ElevenLabs, Google or null', () => {
    expect(GuruVoiceInput.safeParse(null).success).toBe(true)
    expect(GuruVoiceInput.safeParse({ provider: 'mac' }).success).toBe(true)
    expect(GuruVoiceInput.safeParse({ provider: 'elevenlabs', voiceId: 'EXAVITQu4vr4xnSDxMaL' }).success).toBe(true)
    expect(GuruVoiceInput.safeParse({ provider: 'google', voiceName: 'tr-TR-Wavenet-B' }).success).toBe(true)
    expect(GuruVoiceInput.safeParse({ provider: 'say' }).success).toBe(false)
  })

  test('UpdateGuruInput takes an id and any draft fields', () => {
    expect(UpdateGuruInput.safeParse({ id: ID, voice: { provider: 'mac' } }).success).toBe(true)
    expect(UpdateGuruInput.safeParse({ id: ID, personality: 'x' }).success).toBe(true)
    expect(UpdateGuruInput.safeParse({ personality: 'x' }).success).toBe(false)
    expect(UpdateGuruInput.safeParse({ id: ID, face: 'AB' }).success).toBe(false)
  })

  test('CopyGuruInput moves no plans unless asked', () => {
    expect(CopyGuruInput.parse({ id: ID })).toEqual({ id: ID, movePlans: false })
    expect(CopyGuruInput.parse({ id: ID, movePlans: true })).toEqual({ id: ID, movePlans: true })
  })

  test('ids are uuids', () => {
    expect(GuruIdInput.safeParse({ id: 'ahmet' }).success).toBe(false)
    expect(SetPlanGuruInput.safeParse({ planId: ID, guruId: ID }).success).toBe(true)
    expect(SetPlanGuruInput.safeParse({ planId: ID, guruId: 'ahmet' }).success).toBe(false)
  })

  test('PreviewGuruVoiceInput needs a voice and a language', () => {
    expect(PreviewGuruVoiceInput.safeParse({ voice: { provider: 'google', voiceName: 'tr-TR-Wavenet-B' }, lang: 'tr' }).success).toBe(true)
    expect(PreviewGuruVoiceInput.safeParse({ voice: null, lang: 'tr' }).success).toBe(false)
    expect(PreviewGuruVoiceInput.safeParse({ voice: { provider: 'mac' }, lang: '-v' }).success).toBe(false)
  })

  test('GreetGuruInput is the character part of a draft', () => {
    const { name, role, personality, speaks, explainsIn, correction } = nermin
    expect(GreetGuruInput.parse({ name, role, personality, speaks, explainsIn, correction })).toEqual({ name, role, personality, speaks, explainsIn, correction })
    expect(GreetGuruInput.safeParse({ name, role, personality, speaks: [], explainsIn, correction }).success).toBe(false)
  })

  test('getMemory may name a Guru', () => {
    expect(GetMemoryInput.safeParse(undefined).success).toBe(true)
    expect(GetMemoryInput.safeParse({}).success).toBe(true)
    expect(GetMemoryInput.safeParse({ guruId: ID }).success).toBe(true)
    expect(GetMemoryInput.safeParse({ guruId: 'x' }).success).toBe(false)
  })

  test('CreatePlanInput takes an optional Guru', () => {
    const base = { language: 'tr', explanationLocale: 'en', nativeLanguage: 'ar', targetLevel: 'A2', minutesPerDay: 20, start: { mode: 'new' } }
    expect(CreatePlanInput.safeParse(base).success).toBe(true)
    expect(CreatePlanInput.parse({ ...base, guruId: ID }).guruId).toBe(ID)
    expect(CreatePlanInput.safeParse({ ...base, guruId: 'ahmet' }).success).toBe(false)
  })
})
