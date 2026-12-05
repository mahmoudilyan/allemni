import type { NewNodeDTO, SessionDTO, VoiceStatusDTO, WordDTO } from '@allemni/contract'
import { screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { createFakeApi } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { SessionRunner } from './SessionRunner'

const VOICE: VoiceStatusDTO = { tts: { lang: 'tr', voice: null, provider: 'mac' }, stt: 'not_installed', sttReady: false, download: null, autoplay: false, rate: 1 }

const node: NewNodeDTO = {
  nodeId: 'tr.a1.home',
  title: { en: 'At home' },
  type: 'can_do',
  level: 'A1',
  verified: true,
  explanation: null,
  examples: [{ target: 'Evde kimse yok.', gloss: { en: 'Nobody is at home.' }, audio: false }],
  items: [
    { target: 'ev', gloss: { en: 'house' }, audio: false },
    { target: 'kimse', gloss: { en: 'nobody' }, audio: false },
  ],
}

const WORDS: Record<string, WordDTO> = {
  ev: { word: 'ev', rank: 37, entries: [{ pos: 'noun', glosses: ['house', 'home'] }] },
  kimse: { word: 'kimse', rank: null, entries: [] },
}

function runLesson() {
  const lesson: SessionDTO = { id: 'session-lookup', totalMinutes: 5, goalMinutes: 20, empty: null, steps: [{ kind: 'new', minutes: 3, nodes: [node] }] }
  const api = createFakeApi({
    startSession: async () => lesson,
    getVoiceStatus: async () => VOICE,
    lookupWord: async ({ word }) => WORDS[word] ?? { word, rank: null, entries: [] },
  })
  return renderApp({ api, screens: { today: SessionRunner } })
}

describe('WordLookup', () => {
  test('each item is a disclosure button that shows its dictionary entry, part of speech and frequency', async () => {
    const { api, user } = runLesson()
    const items = await screen.findByRole('region', { name: 'Words and phrases' })
    const ev = within(items).getByRole('button', { name: 'ev' })
    expect(ev).toHaveAttribute('aria-expanded', 'false')
    expect(within(screen.getByRole('region', { name: 'Examples' })).queryByRole('button', { name: 'Evde kimse yok.' })).not.toBeInTheDocument()

    await user.click(ev)
    expect(ev).toHaveAttribute('aria-expanded', 'true')
    const panel = document.getElementById(ev.getAttribute('aria-controls') ?? '') as HTMLElement
    expect(await within(panel).findByText('house; home')).toBeInTheDocument()
    expect(within(panel).getByText('noun')).toBeInTheDocument()
    expect(within(panel).getByText('Top 100 word')).toBeInTheDocument()
    expect(api.calls.lookupWord).toEqual([{ word: 'ev' }])
  })

  test('a word missing from the dictionary says so', async () => {
    const { user } = runLesson()
    await user.click(await screen.findByRole('button', { name: 'kimse' }))
    expect(await screen.findByText('Not in the dictionary yet')).toBeInTheDocument()
  })

  test('Escape closes the panel and focus stays on the word', async () => {
    const { user } = runLesson()
    const ev = await screen.findByRole('button', { name: 'ev' })
    await user.click(ev)
    await screen.findByText('house; home')
    await user.keyboard('{Escape}')
    expect(ev).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('house; home')).not.toBeInTheDocument()
    expect(ev).toHaveFocus()
  })
})
