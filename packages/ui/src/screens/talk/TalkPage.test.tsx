import type { AiStatusDTO, NodeRefDTO, RoadmapDTO, AllemniApi, VoiceSettingsDTO, VoiceStatusDTO } from '@allemni/contract'
import type { NodeStatus } from '@allemni/core'
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { encodeWav, listen, recordWav } from '../../audio/recordWav'
import { createFakeApi } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'

vi.mock('../../audio/recordWav', async (original) => ({
  ...(await original<typeof import('../../audio/recordWav')>()),
  recordWav: vi.fn(),
  listen: vi.fn(),
}))

const READY: AiStatusDTO = { mode: 'api_key', hasKey: true, state: 'ready', issue: null, spentTodayUsd: 0, dailyBudgetUsd: 1 }
const THREAD = '00000000-0000-4000-8000-0000000000aa'

function node(nodeId: string, title: string, type: NodeRefDTO['type'], status: NodeStatus) {
  return { nodeId, title: { en: title }, type, level: 'A1', verified: true, status }
}

const ROADMAP: RoadmapDTO = {
  targetLevel: 'A2',
  levels: [
    {
      level: 'A1',
      nodes: [
        node('tr.a1.can-do.order-drinks', 'Order a drink', 'can_do', 'mastered'),
        node('tr.a1.can-do.greet', 'Greet someone', 'can_do', 'learning'),
        node('tr.a1.can-do.directions', 'Ask for directions', 'can_do', 'locked'),
        node('tr.a1.grammar.plural', 'Plurals', 'grammar', 'mastered'),
      ],
    },
  ],
}

async function openTalk(overrides: Partial<AllemniApi> = {}) {
  const api = createFakeApi({
    getRoadmap: async () => ROADMAP,
    getAiStatus: async () => READY,
    startTalk: async () => ({ threadId: THREAD, opening: 'Merhaba! Ne içmek istersiniz?' }),
    ...overrides,
  })
  const rendered = renderApp({ api })
  const nav = await screen.findByRole('navigation')
  await rendered.user.click(within(nav).getByRole('button', { name: 'Talk' }))
  const main = within(screen.getByRole('main'))
  await main.findByRole('heading', { level: 1, name: 'Talk' })
  return { ...rendered, api, main }
}

describe('Talk page', () => {
  test('offers a free talk, then the situations the learner has learned, not locked ones or grammar', async () => {
    const { main } = await openTalk()
    const list = within(await main.findByRole('list', { name: 'Choose a situation' }))
    expect(list.getAllByRole('button').map((b) => b.querySelector('[data-title]')?.textContent)).toEqual([
      'Anything you’ve learned',
      'Order a drink',
      'Greet someone',
    ])
  })

  test('a free talk covers everything learned, grammar included', async () => {
    const { main, user, api } = await openTalk()
    await user.click(await main.findByRole('button', { name: /^Anything you’ve learned/ }))
    await main.findByText('Merhaba! Ne içmek istersiniz?')
    expect(api.calls.startTalk).toEqual([{ nodeIds: ['tr.a1.can-do.order-drinks', 'tr.a1.can-do.greet', 'tr.a1.grammar.plural'] }])
  })

  test('choosing a situation starts a talk about it', async () => {
    const { main, user, api } = await openTalk()
    await user.click(await main.findByRole('button', { name: 'Order a drink' }))
    expect(await main.findByText('Merhaba! Ne içmek istersiniz?')).toHaveAttribute('lang', 'tr')
    expect(api.calls.startTalk).toEqual([{ nodeIds: ['tr.a1.can-do.order-drinks'] }])
  })

  test('finishing the conversation returns to the situations', async () => {
    const { main, user, api } = await openTalk()
    await user.click(await main.findByRole('button', { name: 'Order a drink' }))
    await user.click(await main.findByRole('button', { name: 'Finish conversation' }))
    expect(api.calls.endTalk).toEqual([{ threadId: THREAD }])
    expect(await main.findByRole('list', { name: 'Choose a situation' })).toBeInTheDocument()
  })

  test('with nothing learned yet it points back to Today', async () => {
    const { main, user } = await openTalk({ getRoadmap: async () => ({ targetLevel: 'A2', levels: [] }) })
    expect(await main.findByRole('heading', { name: 'No situations yet' })).toBeInTheDocument()
    await user.click(main.getByRole('button', { name: 'Go to Today' }))
    expect(screen.queryByRole('heading', { name: 'No situations yet' })).toBeNull()
  })
})

const VOICE: VoiceStatusDTO = { tts: { lang: 'tr', voice: 'Yelda', provider: 'mac' }, stt: 'not_installed', sttReady: true, download: null, autoplay: false, rate: 1 }
// A 44-byte header plus one PCM16 sample.
const WAV = encodeWav(new Float32Array([0.5]), 16_000)
const SEND_ON_SPEECH = 'allemni.talk.sendOnSpeech'

describe('Talk page speech', () => {
  beforeEach(() => {
    vi.mocked(recordWav).mockImplementation(async () => ({ stop: async () => WAV }))
  })
  afterEach(() => localStorage.removeItem(SEND_ON_SPEECH))

  const speech = {
    getVoiceStatus: async () => VOICE,
    getVoiceSettings: async () => ({ ...(await createFakeApi().getVoiceSettings()), handsFree: false }),
    transcribe: async () => ({ text: 'Bir çay lütfen', provider: 'elevenlabs' as const }),
    sendTalk: async () => ({ reply: 'Tabii, hemen.', mistakes: [], turnsLeft: 5 }),
  }

  async function speak(main: Awaited<ReturnType<typeof openTalk>>['main'], user: Awaited<ReturnType<typeof openTalk>>['user']) {
    const mic = await main.findByRole('button', { name: /Speak/ })
    mic.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(mic).toHaveAttribute('aria-pressed', 'true'))
    await user.keyboard('{Enter}')
  }

  test('the mic puts what was said in the box to edit, and Enter sends it', async () => {
    const { main, user, api } = await openTalk(speech)
    await user.click(await main.findByRole('button', { name: 'Order a drink' }))
    const field = await main.findByRole('textbox', { name: 'Your message' })
    await speak(main, user)

    await waitFor(() => expect(field).toHaveValue('Bir çay lütfen'))
    expect(api.calls.sendTalk).toHaveLength(0)
    await user.type(field, '{Enter}')
    await waitFor(() => expect(api.calls.sendTalk).toEqual([{ threadId: THREAD, submissionId: expect.any(String), text: 'Bir çay lütfen' }]))
    expect(await main.findByText('Tabii, hemen.')).toBeInTheDocument()
  })

  test('“Send as soon as I stop speaking” is off at first; turned on, a transcript is sent at once and the choice is kept', async () => {
    const { main, user, api } = await openTalk(speech)
    await user.click(await main.findByRole('button', { name: 'Order a drink' }))
    const auto = await main.findByRole('switch', { name: 'Send as soon as I stop speaking' })
    expect(auto).not.toBeChecked()
    await user.click(auto)
    expect(auto).toBeChecked()
    expect(localStorage.getItem(SEND_ON_SPEECH)).toBe('1')

    await speak(main, user)
    await waitFor(() => expect(api.calls.sendTalk).toEqual([{ threadId: THREAD, submissionId: expect.any(String), text: 'Bir çay lütfen' }]))
  })

  test('without speech input set up, the mic is a link to set it up', async () => {
    const { main, user } = await openTalk({ ...speech, getVoiceStatus: async () => ({ ...VOICE, sttReady: false }) })
    await user.click(await main.findByRole('button', { name: 'Order a drink' }))
    const setUp = await main.findByRole('link', { name: 'Set up speech input' })
    expect(setUp).toHaveAttribute('href', '#settings/voice')
    expect(main.queryByRole('button', { name: /Speak/ })).not.toBeInTheDocument()
  })
})

describe('Talk page hands-free', () => {
  test('with hands-free on, a picked situation is spoken to with no clicks; Push-to-talk brings the composer back', async () => {
    vi.mocked(listen).mockImplementation(({ signal }) => new Promise((resolve) => signal.addEventListener('abort', () => resolve(null), { once: true })))
    const settings: Partial<VoiceSettingsDTO> = { handsFree: true, endSilenceMs: 1500 }
    const { main, user } = await openTalk({
      getVoiceStatus: async () => ({ ...VOICE, tts: { lang: 'tr', voice: null, provider: 'mac' } }),
      getVoiceSettings: async () => ({ ...(await createFakeApi().getVoiceSettings()), ...settings }),
    })
    await user.click(await main.findByRole('button', { name: 'Order a drink' }))
    const bar = await main.findByRole('region', { name: 'Hands-free speaking' })
    await waitFor(() => expect(within(bar).getByRole('status')).toHaveTextContent('Listening'))
    expect(vi.mocked(listen).mock.calls[0]?.[0].endSilenceMs).toBe(1500)
    expect(main.queryByRole('textbox', { name: 'Your message' })).not.toBeInTheDocument()
    // Sending on speech is a push-to-talk choice; it shows again with the composer.
    expect(main.queryByRole('switch', { name: 'Send as soon as I stop speaking' })).not.toBeInTheDocument()
    await user.click(within(bar).getByRole('button', { name: 'Push-to-talk' }))
    expect(await main.findByRole('switch', { name: 'Send as soon as I stop speaking' })).toBeInTheDocument()
    expect(main.getByRole('button', { name: /Speak/ })).toHaveFocus()

    expect(vi.mocked(listen).mock.calls[0]?.[0].signal.aborted).toBe(true)
  })
})
