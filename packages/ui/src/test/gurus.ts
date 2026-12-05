import type { GuruDTO } from '@allemni/contract'
import { FAKE_AHMET, FAKE_PLAN, guruRef } from './fakeApi'

const skill = (id: string, kind: 'method' | 'helper', name: string, line: string) => ({ id, kind, name, line, active: true })

export const FAKE_DENIZ: GuruDTO = {
  ...FAKE_AHMET,
  id: '00000000-0000-4000-8000-0000000000d2',
  name: 'Deniz',
  face: 'D',
  color: 'b',
  role: 'Backend engineering mentor',
  blurb: 'Go, Postgres and system design. Reviews your code and sets real tasks, not quizzes.',
  personality: 'Direct and practical.',
  speaks: ['en'],
  explainsIn: ['en'],
  correction: 'every',
  skills: [skill('project-method', 'method', 'Project-based plan', 'Builds stages that end with something you make'), { id: 'code-review', kind: 'helper' as const, name: 'Code review', line: 'Comes later', active: false }],
  sources: [
    { kind: 'mcp', title: 'GitHub' },
    { kind: 'youtube_library', title: 'GopherCon talks' },
    { kind: 'book', title: 'Designing Data-Intensive Applications' },
  ],
  plans: [],
}

export const FAKE_KEREM: GuruDTO = {
  ...FAKE_DENIZ,
  id: '00000000-0000-4000-8000-0000000000d3',
  name: 'Kerem',
  face: 'K',
  color: 'c',
  role: 'AI engineering tutor',
  blurb: 'Agents, RAG, evals.',
  skills: [skill('paper-method', 'method', 'Paper reading', 'Builds stages around readings and explain-back')],
  sources: [{ kind: 'mcp', title: 'arXiv' }],
}

export const FAKE_SELIN: GuruDTO = {
  ...FAKE_DENIZ,
  id: '00000000-0000-4000-8000-0000000000d4',
  name: 'Selin',
  face: 'S',
  color: 'd',
  role: 'Mathematics coach',
  blurb: 'YÖS and SAT maths.',
  speaks: ['ar', 'en'],
  explainsIn: ['ar', 'en'],
  skills: [skill('worked-examples-method', 'method', 'Worked examples', 'Builds stages of worked examples and timed practice')],
  sources: [{ kind: 'book', title: 'YÖS question bank 2025' }],
}

/** The learner's own Guru, who speaks Turkish like Ahmet. */
export const FAKE_NERMIN: GuruDTO = {
  ...FAKE_AHMET,
  id: '00000000-0000-4000-8000-0000000000e1',
  name: 'Nermin Teyze',
  face: 'N',
  color: 'b',
  role: 'Neighbour for everyday chat',
  origin: 'user',
  blurb: '',
  personality: 'Chatty and kind.',
  explainsIn: [],
  skills: FAKE_AHMET.skills.slice(0, 2),
  sources: [],
  plans: [],
  editable: true,
}

/** The preset language teacher who speaks every plan language; the default for a language plan Ahmet does not speak. */
export const FAKE_LALE: GuruDTO = {
  ...FAKE_AHMET,
  id: '00000000-0000-4000-8000-0000000000d5',
  name: 'Lale',
  face: 'L',
  color: 'b',
  role: 'Language teacher',
  blurb: 'Teaches any of the app’s languages, A1 to C2.',
  speaks: ['tr', 'en', 'ar', 'de', 'es', 'fr'],
  sources: [],
  plans: [],
}

/** The learner's own Guru who speaks German. */
export const FAKE_HANNA: GuruDTO = {
  ...FAKE_NERMIN,
  id: '00000000-0000-4000-8000-0000000000e2',
  name: 'Hanna',
  face: 'H',
  color: 'c',
  role: 'Berlin friend',
  speaks: ['de'],
}

/** Presets first, in the server's order, then the learner's own. */
export const FAKE_GURUS: GuruDTO[] = [FAKE_AHMET, FAKE_LALE, FAKE_DENIZ, FAKE_KEREM, FAKE_SELIN, FAKE_NERMIN, FAKE_HANNA]

/** The fake plan, taught by Nermin. */
export const NERMIN_PLAN = { ...FAKE_PLAN, guru: guruRef(FAKE_NERMIN) }
