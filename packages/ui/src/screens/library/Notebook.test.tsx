import type { MemoryDTO, MemoryHitDTO, NoteDTO, SessionDTO, AllemniApi } from '@allemni/contract'
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_AHMET, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { Notebook } from './Notebook'

const NOTE: NoteDTO = { id: 'note-1', text: 'Prefers Arabic explanations', source: 'learner', createdAt: '2026-11-10T09:00:00.000Z' }

const MEMORY: MemoryDTO = {
  recent: 'This week: 3 sessions, 1 talk.\n- Practised At the café (4), Numbers (2)\n- Mistake: "bir simitler" → "bir simit" (2×)\nNext focus: Plurals',
  scope: 'Turkish, A1 → A2, new start.\n18 of 60 topics mastered, 20 minutes a day.',
  preferences: 'Explanations in Arabic. Voice 1×, autoplay on.',
  notes: [NOTE],
}

const SESSION: SessionDTO = {
  id: 'session-1',
  totalMinutes: 20,
  goalMinutes: 20,
  empty: null,
  steps: [
    {
      kind: 'reviews',
      minutes: 6,
      cards: ['a', 'b', 'c'].map((id) => ({ cardId: id, nodeId: id, target: id, gloss: { en: id }, audio: false, mode: 'recall' as const })),
    },
    { kind: 'new', minutes: 4, nodes: [{ nodeId: 'n', title: { en: 'n' }, type: 'grammar', level: 'A1', verified: true, explanation: null, examples: [], items: [] }] },
  ],
}

function open(overrides: Partial<AllemniApi> = {}, arabic = false, guru = false) {
  const user = arabic ? { ...FAKE_USER, uiLocale: 'ar' as const, explanationLocale: 'ar' as const } : FAKE_USER
  const api = createFakeApi({ getMemory: async () => MEMORY, startSession: async () => SESSION, ...overrides }, { user })
  const Screen = guru ? () => <Notebook guruId={FAKE_AHMET.id} guruName="Ahmet" /> : Notebook
  return { ...renderApp({ api, screens: { today: Screen } }), api }
}

const layer = async (name: string) => within(await screen.findByRole('region', { name }))

afterEach(() => {
  history.replaceState(null, '', location.pathname)
})

describe('Notebook', () => {
  test('the Diary shows the plan document and counts what today holds', async () => {
    open()
    const activity = await layer('Diary')
    expect(await activity.findByText('3 cards due today')).toBeInTheDocument()
    expect(activity.getByText('1 new topic today')).toBeInTheDocument()
    expect(await activity.findByText('Turkish, A1 → A2, new start.')).toBeInTheDocument()
    expect(activity.getByText('18 of 60 topics mastered, 20 minutes a day.')).toBeInTheDocument()
  })

  test('Recaps show the Recent document your Gurus read, one line per item', async () => {
    open()
    const summaries = await layer('Recaps')
    expect(await summaries.findByText('This week: 3 sessions, 1 talk.')).toBeInTheDocument()
    const practised = summaries.getByText('Practised At the café (4), Numbers (2)')
    expect(practised).toHaveAttribute('dir', 'auto')
    expect(summaries.getAllByRole('listitem')).toHaveLength(4)
  })

  test('About me shows the notes and preferences, and links to editing the notes', async () => {
    const { user } = open()
    const profile = await layer('About me')
    expect(await profile.findByText('Prefers Arabic explanations')).toBeInTheDocument()
    expect(profile.getByText('Explanations in Arabic. Voice 1×, autoplay on.')).toBeInTheDocument()

    await user.click(profile.getByRole('link', { name: 'Edit notes' }))
    expect(await screen.findByRole('region', { name: 'About me' })).toBeInTheDocument()
    expect(location.hash).toBe('#settings/tutorMemory')
  })

  test('empty layers say what fills them', async () => {
    open({ getMemory: async () => ({ recent: null, scope: null, preferences: null, notes: [] }) })
    expect(await (await layer('About me')).findByText('No notes yet. Your Gurus add them as they learn how you study.')).toBeInTheDocument()
    expect(await (await layer('Recaps')).findByText('The first recap appears after your first session.')).toBeInTheDocument()
  })

  test('a layer that cannot load says so', async () => {
    open({ getMemory: async () => Promise.reject(new Error('down')) })
    expect(await (await layer('Recaps')).findByText('Couldn’t load this. Try again later.', {}, { timeout: 3000 })).toBeInTheDocument()
  })

  test('memory search finds notes, summaries and talk turns', async () => {
    const hits: MemoryHitDTO[] = [
      { kind: 'talk', text: 'Bir simit, lütfen.', at: '2026-11-11T10:00:00.000Z' },
      { kind: 'summary', text: 'Practised ordering simit', at: '2026-11-10T10:00:00.000Z' },
    ]
    const { api, user } = open({ searchMemory: async () => hits })
    await user.type(await screen.findByRole('searchbox', { name: 'Search what your Gurus remember' }), 'simit')
    const results = within(await screen.findByRole('list', { name: 'Memory matches' }))
    expect(await results.findByText('Bir simit, lütfen.')).toHaveAttribute('dir', 'auto')
    expect(results.getByText('Talk · Nov 11, 2026')).toBeInTheDocument()
    expect(results.getByText('Recap · Nov 10, 2026')).toBeInTheDocument()
    expect(api.calls.searchMemory).toEqual([{ query: 'simit' }])
  })

  test('renders in Arabic with the prototype’s copy', async () => {
    open({}, true)
    expect(await screen.findByRole('heading', { level: 2, name: 'ما يعرفه مرشدوك عنك' })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'الخلاصات' })).toBeInTheDocument()
  })

  test('Library names the notebook for all your Gurus, with no layer numbers', async () => {
    open()
    expect(await screen.findByRole('heading', { level: 2, name: 'What your Gurus know about you' })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Recaps' })).toHaveTextContent('Written after each session and talk.')
    expect(screen.queryByText(/^L[123]$/)).not.toBeInTheDocument()
  })

  test('on a Guru, the notebook is that Guru’s and names it', async () => {
    const { api } = open({}, false, true)
    const recaps = await layer('Recaps')
    expect(recaps.getByText(/Written by/)).toHaveTextContent('Written by Ahmet after each session.')
    expect(recaps.getByText('Ahmet').tagName).toBe('BDI')
    expect((await layer('About me')).getByText(/reads them first/)).toHaveTextContent('Notes you can edit. Ahmet reads them first.')
    expect(screen.getByRole('region', { name: 'What I know about you' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
    expect(screen.queryByText(/^L[123]$/)).not.toBeInTheDocument()
    expect(api.calls.getMemory).toEqual([{ guruId: FAKE_AHMET.id }])
  })
})
