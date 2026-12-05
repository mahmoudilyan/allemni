import type { Dispatch } from 'react'
import type { CorrectionStyle, CreateGuruInput, GuruColor, GuruDTO, GuruVoiceDTO } from '@allemni/contract'
import { GURU_FACE, isSkillId, LOCALES, skillById, type Locale, type SkillId, type SkillKind } from '@allemni/core'

/** The six steps of Make a Guru (prototype C `BSTEPS`). */
export const STEPS = ['who', 'calling', 'craft', 'sources', 'voice', 'meet'] as const
export type Step = (typeof STEPS)[number]

export const MAX_NAME = 40
export const MAX_ROLE = 80
export const MAX_PERSONALITY = 600
/** The personality counter shows from here on. */
export const PERSONALITY_COUNTER_FROM = 500
export const MAX_HELPERS = 5

/** The languages a Guru can teach in, in the order the Teaches in list shows them. */
export const TEACHES = ['tr', 'en', 'ar', 'de', 'es', 'fr'] as const

// Letters the Face picker offers after the name's own first letter.
const FACES: Record<Locale, readonly string[]> = {
  en: ['A', 'N', 'D', 'K', 'S', 'Ç', 'Ö', 'Ş'],
  ar: ['ا', 'ن', 'د', 'ك', 'س', 'م', 'ل', 'ر'],
}
const FACE_COUNT = 8

export type DraftSkill = { id: SkillId; kind: SkillKind }

/** Everything the Make a Guru dialog fills in, before it is saved. */
export interface Draft {
  name: string
  face: string
  /** False while the face follows the name's first letter. */
  faceChosen: boolean
  color: GuruColor
  role: string
  personality: string
  speaks: string[]
  explainsIn: Locale[]
  correction: CorrectionStyle
  skills: DraftSkill[]
  voice: GuruVoiceDTO
}

const DEFAULT_SKILLS: DraftSkill[] = [
  { id: 'cefr-method', kind: 'method' },
  { id: 'role-play', kind: 'helper' },
]

export function emptyDraft(locale: Locale): Draft {
  return {
    name: '',
    face: FACES[locale][0] ?? 'A',
    faceChosen: false,
    color: 'a',
    role: '',
    personality: '',
    speaks: ['tr'],
    explainsIn: [locale],
    correction: 'gentle',
    skills: DEFAULT_SKILLS,
    voice: null,
  }
}

// Skills the catalogue no longer has are dropped rather than sent back.
function draftSkills(guru: GuruDTO): DraftSkill[] {
  return guru.skills.flatMap((s) => (isSkillId(s.id) ? [{ id: s.id, kind: s.kind }] : []))
}

/** A saved Guru as a draft, to edit it or to start from it. */
export function fromGuru(guru: GuruDTO): Draft {
  return {
    name: guru.name,
    face: guru.face,
    faceChosen: true,
    color: guru.color,
    role: guru.role,
    personality: guru.personality,
    speaks: [...guru.speaks],
    explainsIn: [...guru.explainsIn],
    correction: guru.correction,
    skills: draftSkills(guru),
    voice: guru.voice,
  }
}

export function toInput(draft: Draft): CreateGuruInput {
  return {
    name: draft.name.trim(),
    face: draft.face,
    color: draft.color,
    role: draft.role.trim(),
    personality: draft.personality.trim(),
    speaks: draft.speaks,
    explainsIn: draft.explainsIn,
    correction: draft.correction,
    skills: [...draft.skills.filter((s) => s.kind === 'method'), ...draft.skills.filter((s) => s.kind === 'helper')],
    voice: draft.voice,
  }
}

export type DraftField = 'name' | 'role' | 'personality' | 'skills'
/** `message` is a key under `gurus.make.errors`. */
export type DraftError = { field: DraftField; message: 'nameRequired' | 'roleRequired' | 'personalityLong' | 'methodRequired' }

/** What keeps a step from going on, in the order its fields show. */
export function stepErrors(draft: Draft, step: Step): DraftError[] {
  const errors: DraftError[] = []
  if (step === 'who' && !draft.name.trim()) errors.push({ field: 'name', message: 'nameRequired' })
  if (step === 'calling') {
    if (!draft.role.trim()) errors.push({ field: 'role', message: 'roleRequired' })
    if (draft.personality.trim().length > MAX_PERSONALITY) errors.push({ field: 'personality', message: 'personalityLong' })
  }
  if (step === 'craft' && draft.skills.filter((s) => s.kind === 'method').length !== 1) {
    errors.push({ field: 'skills', message: 'methodRequired' })
  }
  return errors
}

/** The name's first letter as a face, or null when it does not start with a letter. */
function firstLetter(name: string): string | null {
  const first = [...name.trim()][0]?.toUpperCase()
  return first && GURU_FACE.test(first) ? first : null
}

/** The Face picker's letters: the name's first letter, then the script's own, and the current face if it is neither. */
export function faceOptions(name: string, face: string, locale: Locale): string[] {
  const first = firstLetter(name)
  const letters = [...new Set([...(first ? [first] : []), ...FACES[locale]])]
  return (letters.includes(face) ? letters : [face, ...letters]).slice(0, FACE_COUNT)
}

/** The Speaks choices for a language: alone, or explaining in each interface language that is not itself, then in all of them. */
export function speaksOptions(language: string): { key: string; explainsIn: Locale[] }[] {
  const others = LOCALES.filter((l) => l !== language)
  const options: Locale[][] = [[], ...others.map((l) => [l])]
  if (others.length > 1) options.push(others)
  return options.map((explainsIn) => ({ key: explainsIn.join('+') || 'only', explainsIn }))
}

/** The Speaks choice a draft is on, in the order `speaksOptions` writes it. */
export function speaksKey(draft: Draft): string {
  return LOCALES.filter((l) => draft.explainsIn.includes(l)).join('+') || 'only'
}

/** What every step gets: the draft, a way to change it, and the error to show under a field after Continue. */
export type StepProps = {
  draft: Draft
  dispatch: Dispatch<DraftAction>
  error(field: DraftField): string | undefined
  /** Continue moves focus to the first field with an error. */
  fieldRef(field: DraftField): (element: HTMLElement | null) => void
}

export type DraftAction =
  | { type: 'set'; patch: Partial<Omit<Draft, 'name' | 'face' | 'faceChosen'>> }
  | { type: 'name'; name: string }
  | { type: 'face'; face: string }
  | { type: 'startFrom'; guru: GuruDTO | null; locale: Locale }
  | { type: 'teaches'; language: string }
  | { type: 'method'; id: SkillId }
  | { type: 'helper'; id: SkillId }
  | { type: 'removeSkill'; id: SkillId }
  | { type: 'reset'; draft: Draft }

export function draftReducer(draft: Draft, action: DraftAction): Draft {
  switch (action.type) {
    case 'set':
      return { ...draft, ...action.patch }
    case 'name':
      return { ...draft, name: action.name, face: draft.faceChosen ? draft.face : (firstLetter(action.name) ?? emptyFace(draft.face)) }
    case 'face':
      return { ...draft, face: action.face, faceChosen: true }
    case 'startFrom': {
      // Who stays as typed; the character, skills and voice come from the preset (or go back to blank).
      const from = action.guru ? fromGuru(action.guru) : emptyDraft(action.locale)
      return { ...from, name: draft.name, face: draft.face, faceChosen: draft.faceChosen, color: draft.color }
    }
    case 'teaches':
      return { ...draft, speaks: [action.language], explainsIn: draft.explainsIn.filter((l) => l !== action.language) }
    case 'method':
      if (skillById(action.id)?.kind !== 'method') return draft
      return { ...draft, skills: [{ id: action.id, kind: 'method' }, ...draft.skills.filter((s) => s.kind !== 'method')] }
    case 'helper': {
      if (skillById(action.id)?.kind !== 'helper') return draft
      if (draft.skills.some((s) => s.id === action.id)) return { ...draft, skills: draft.skills.filter((s) => s.id !== action.id) }
      if (draft.skills.filter((s) => s.kind === 'helper').length >= MAX_HELPERS) return draft
      return { ...draft, skills: [...draft.skills, { id: action.id, kind: 'helper' }] }
    }
    case 'removeSkill':
      return { ...draft, skills: draft.skills.filter((s) => s.id !== action.id) }
    case 'reset':
      return action.draft
  }
}

// A name with no letter to show keeps the script's first face.
function emptyFace(current: string): string {
  return Object.values(FACES).find((faces) => faces.includes(current))?.[0] ?? current
}
