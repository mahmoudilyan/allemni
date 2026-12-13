import type { AiStatusDTO, AppEvent, SendTalkInput, SessionDTO, SpeakInput, TalkReplyDTO, AllemniApi, VoiceSettingsDTO, VoiceStatusDTO } from '@allemni/contract'
import { act, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { listen, recordWav, type ListenOptions } from '../../audio/recordWav'
import { expectNotClipped } from '../../test/clipping'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { SessionRunner } from './SessionRunner'

vi.mock('../../audio/recordWav', async (original) => ({
  ...(await original<typeof import('../../audio/recordWav')>()),
  recordWav: vi.fn(),
  listen: vi.fn(),
}))

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const NODE = 'tr.a1.can-do.order-drinks'
const THREAD = '00000000-0000-4000-8000-0000000000aa'

const READY: AiStatusDTO = { mode: 'api_key', hasKey: true, state: 'ready', issue: null, spentTodayUsd: 0.1, dailyBudgetUsd: 1 }

function plan(): SessionDTO {
  return {
    id: 'session-1',
    totalMinutes: 5,
    goalMinutes: 20,
    empty: null,
    steps: [{ kind: 'talk', minutes: 5, nodes: [{ nodeId: NODE, title: { en: 'Order a drink' }, type: 'can_do', level: 'A1', verified: true }] }],
  }
}

function runTalk(overrides: Partial<AllemniApi> = {}, init?: Parameters<typeof createFakeApi>[1]) {
  const listeners = new Set<(event: AppEvent) => void>()
  const fake = createFakeApi(
    {
      startSession: async () => plan(),
      getAiStatus: async () => READY,
      startTalk: async () => ({ threadId: THREAD, opening: 'Merhaba! Ne içmek istersiniz?' }),
      sendTalk: async () => ({ reply: 'Tabii, hemen geliyor.', mistakes: [], turnsLeft: 3 }),
      ...overrides,
    },
    init,
  )
  const api = Object.assign(fake, {
    onEvent(listener: (event: AppEvent) => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  })
  const emit = (event: AppEvent) => act(() => listeners.forEach((l) => l(event)))
  return { ...renderApp({ api, screens: { today: SessionRunner } }), emit, listeners }
}

const sent = (calls: unknown[]) => calls as SendTalkInput[]
const transcript = () => screen.getByRole('log', { name: 'Transcript' })

describe('TalkStep', () => {
  test('opens the conversation for the step’s topics with the tutor’s first line in Turkish', async () => {
    const { api } = runTalk()
    const opening = await screen.findByText('Merhaba! Ne içmek istersiniz?')
    expect(opening).toHaveAttribute('lang', 'tr')
    expect(opening).toHaveAttribute('dir', 'auto')
    expect(api.calls.startTalk).toEqual([{ nodeIds: [NODE] }])
  })

  test('a talk over many topics names three and counts the rest, but covers them all', async () => {
    const nodes = Array.from({ length: 7 }, (_, i) => ({
      nodeId: `tr.a1.grammar.t${i}`,
      title: { en: `Topic ${i}` },
      type: 'grammar' as const,
      level: 'A1',
      verified: true,
    }))
    const { api } = runTalk({
      startSession: async () => ({ ...plan(), steps: [{ kind: 'talk', minutes: 5, nodes }] }),
    })
    const topics = await screen.findByRole('list', { name: 'Topics' })
    expect(within(topics).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Topic 0', 'Topic 1', 'Topic 2', '+4 more'])
    await screen.findByText('Merhaba! Ne içmek istersiniz?')
    expect(api.calls.startTalk).toEqual([{ nodeIds: nodes.map((n) => n.nodeId) }])
  })

  test('streamed deltas render progressively, then the final reply replaces the stream', async () => {
    let resolve: (reply: TalkReplyDTO) => void = () => {}
    const { user, emit } = runTalk({ sendTalk: () => new Promise((r) => (resolve = r)) })

    await user.type(await screen.findByRole('textbox', { name: 'Your message' }), 'Bir çay lütfen{Enter}')
    expect(within(transcript()).getByText('Bir çay lütfen')).toHaveAttribute('dir', 'auto')
    expect(transcript()).toHaveAttribute('aria-busy', 'true')

    emit({ type: 'talk.delta', threadId: THREAD, text: 'Tabii' })
    expect(within(transcript()).getByText('Tabii')).toHaveAttribute('lang', 'tr')
    emit({ type: 'talk.delta', threadId: 'another-thread', text: ' IGNORED' })
    emit({ type: 'talk.delta', threadId: THREAD, text: ', hemen' })
    expect(within(transcript()).getByText('Tabii, hemen')).toBeInTheDocument()

    await act(async () => resolve({ reply: 'Tabii, hemen geliyor!', mistakes: [], turnsLeft: 3 }))
    expect(within(transcript()).getByText('Tabii, hemen geliyor!')).toHaveAttribute('lang', 'tr')
    expect(within(transcript()).queryByText('Tabii, hemen')).not.toBeInTheDocument()
    expect(within(transcript()).queryByText(/IGNORED/)).not.toBeInTheDocument()
    expect(transcript()).not.toHaveAttribute('aria-busy')
    expect(screen.getByRole('textbox', { name: 'Your message' })).toHaveValue('')
  })

  test('a double Enter sends one message; a failed send keeps the text and retries with the same submissionId', async () => {
    let reject: () => void = () => {}
    let fail = true
    const { api, user } = runTalk({
      sendTalk: () =>
        fail
          ? new Promise((_, r) => (reject = () => r(new Error('offline'))))
          : Promise.resolve({ reply: 'Tamam.', mistakes: [], turnsLeft: 2 }),
    })
    const field = await screen.findByRole('textbox', { name: 'Your message' })
    await user.type(field, 'Merhaba{Enter}{Enter}')
    expect(api.calls.sendTalk).toHaveLength(1)

    await act(async () => reject())
    expect(await screen.findByText('Couldn’t send your message. Try again.')).toBeInTheDocument()
    expect(field).toHaveValue('Merhaba')

    fail = false
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('Tamam.')).toBeInTheDocument()
    const [first, retry] = sent(api.calls.sendTalk)
    expect(first?.submissionId).toMatch(UUID)
    expect(retry).toEqual({ threadId: THREAD, submissionId: first?.submissionId, text: 'Merhaba' })
  })

  test('a mistake shows quietly under the learner’s message, with the Turkish parts tagged lang="tr"', async () => {
    const { user } = runTalk({
      sendTalk: async () => ({
        reply: 'Tabii.',
        mistakes: [{ id: 'm-1', nodeId: NODE, kind: 'misconception', utterance: 'bir çay lütfen istiyorum', correction: 'bir çay istiyorum' }],
        turnsLeft: 3,
      }),
    })
    await user.type(await screen.findByRole('textbox', { name: 'Your message' }), 'bir çay lütfen istiyorum{Enter}')

    const line = await screen.findByText(/Saved for review/)
    expect(line).toHaveTextContent('Saved for review: bir çay lütfen istiyorum → bir çay istiyorum')
    expect(within(line).getByText('bir çay lütfen istiyorum')).toHaveAttribute('lang', 'tr')
    expect(within(line).getByText('bir çay istiyorum')).toHaveAttribute('lang', 'tr')
  })

  test('a correction is announced inside the transcript log, under the learner’s own bubble', async () => {
    const { user } = runTalk({
      sendTalk: async () => ({
        reply: 'Hemen geliyor!',
        mistakes: [{ id: 'm-2', nodeId: NODE, kind: 'misconception', utterance: 'bir simitler', correction: 'bir simit' }],
        turnsLeft: 5,
      }),
    })
    await user.type(await screen.findByRole('textbox', { name: 'Your message' }), 'Şekersiz. Ve bir simitler.{Enter}')

    const correction = await within(transcript()).findByText(/Saved for review/)
    const bubble = within(transcript()).getByText('Şekersiz. Ve bir simitler.').closest('div')
    expect(bubble).toContainElement(correction)
  })

  // Review Focus 4: a 12-turn talk keeps every message, unclipped, then ends.
  test('a 12-turn talk keeps every line in the transcript and then ends', async () => {
    let left = 12
    const { user } = runTalk({ sendTalk: async ({ text }) => ({ reply: `Cevap: ${text}`, mistakes: [], turnsLeft: --left }) })
    for (let i = 1; i <= 12; i++) {
      const field = await screen.findByRole('textbox', { name: 'Your message' })
      await user.type(field, `Mesaj ${i}{Enter}`)
      expect(await within(transcript()).findByText(`Cevap: Mesaj ${i}`)).toBeInTheDocument()
    }
    expect(within(transcript()).getAllByText(/^Cevap: /)).toHaveLength(12)
    expect(screen.queryByRole('textbox', { name: 'Your message' })).not.toBeInTheDocument()
    for (let i = 1; i <= 12; i++) expectNotClipped(within(transcript()).getByText(`Mesaj ${i}`))
    expectNotClipped(within(transcript()).getByText('Merhaba! Ne içmek istersiniz?'))
  })

  test('after the first reply, a counter shows the turns taken out of the conversation’s length', async () => {
    const { user } = runTalk({ sendTalk: async () => ({ reply: 'Tabii.', mistakes: [], turnsLeft: 11 }) })
    const field = await screen.findByRole('textbox', { name: 'Your message' })
    expect(screen.queryByText('Turn 1 of 12')).not.toBeInTheDocument()
    await user.type(field, 'Bir çay, lütfen.{Enter}')
    expect(await screen.findByText('Turn 1 of 12')).toBeInTheDocument()
  })

  test('the AI-off notice replaces the conversation when AI isn’t ready, and Skip moves on', async () => {
    const { api, user } = runTalk({ getAiStatus: async () => ({ ...READY, mode: 'none', hasKey: false, state: 'not_configured' }) })

    expect(await screen.findByText('Conversation needs AI. Set it up in Settings.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open AI settings' })).toBeInTheDocument()
    expect(api.calls.startTalk).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Skip conversation' }))
    expect(await screen.findByRole('heading', { name: 'Today’s session is done' })).toBeInTheDocument()
  })

  test('a spent budget says so, and the settings button opens Settings', async () => {
    const { user } = runTalk({ getAiStatus: async () => ({ ...READY, state: 'budget_exceeded' }) })
    expect(await screen.findByText(/Today’s AI budget is used up/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Open AI settings' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
  })

  test('Finish conversation calls endTalk once and moves on', async () => {
    const { api, user } = runTalk()
    await screen.findByText('Merhaba! Ne içmek istersiniz?')
    await user.dblClick(screen.getByRole('button', { name: 'Finish conversation' }))
    expect(await screen.findByRole('heading', { name: 'Today’s session is done' })).toBeInTheDocument()
    expect(api.calls.endTalk).toEqual([{ threadId: THREAD }])
  })

  test('no replies left ends the conversation and hides the message field', async () => {
    const { user } = runTalk({ sendTalk: async () => ({ reply: 'Görüşürüz!', mistakes: [], turnsLeft: 0 }) })
    await user.type(await screen.findByRole('textbox', { name: 'Your message' }), 'Teşekkürler{Enter}')
    expect(await screen.findByText('That’s the end of today’s conversation.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Your message' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Finish conversation' })).toHaveFocus()
  })

  test('Arabic UI: the tutor’s Turkish stays tagged lang="tr", and an Arabic reply is tagged lang="ar"', async () => {
    const { user } = runTalk(
      { sendTalk: async () => ({ reply: 'نعم، "çay" تعني الشاي.', mistakes: [], turnsLeft: 3 }) },
      { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } },
    )
    expect(await screen.findByText('Merhaba! Ne içmek istersiniz?')).toHaveAttribute('lang', 'tr')
    await user.type(screen.getByRole('textbox', { name: 'رسالتك' }), 'ما معنى çay؟{Enter}')
    expect(await screen.findByText('نعم، "çay" تعني الشاي.')).toHaveAttribute('lang', 'ar')
    expect(screen.getByText('ما معنى çay؟')).toHaveAttribute('lang', 'ar')
  })
})

const VOICE: VoiceStatusDTO = { tts: { lang: 'tr', voice: 'Yelda', provider: 'mac' }, stt: 'ready', sttReady: true, download: null, autoplay: false, rate: 1 }
const SETTINGS: VoiceSettingsDTO = {
  tts: 'mac',
  ttsVoiceId: null,
  stt: 'whisper',
  keySaved: false,
  usage: null,
  keyRejected: false,
  googleKeySet: false,
  googleKeyRejected: false,
  googleVoice: null,
  macVoice: 'Yelda',
  macEnhanced: false,
  handsFree: true,
  speakReplies: true,
  endSilenceMs: 1000,
}
const PUSH_TO_TALK = { getVoiceSettings: async () => ({ ...SETTINGS, handsFree: false }) }

describe('TalkStep voice', () => {
  test('each tutor reply has a play button; an Arabic reply has none', async () => {
    const { user } = runTalk({
      ...PUSH_TO_TALK,
      getVoiceStatus: async () => VOICE,
      speak: async () => ({ url: 'allemni-audio://clip/x.m4a' }),
      sendTalk: async () => ({ reply: 'نعم، "çay" تعني الشاي.', mistakes: [], turnsLeft: 3 }),
    })
    await screen.findByText('Merhaba! Ne içmek istersiniz?')
    expect(await within(transcript()).findAllByRole('button', { name: 'Play pronunciation' })).toHaveLength(1)
    await user.type(screen.getByRole('textbox', { name: 'Your message' }), 'çay?{Enter}')
    await screen.findByText('نعم، "çay" تعني الشاي.')
    expect(within(transcript()).getAllByRole('button', { name: 'Play pronunciation' })).toHaveLength(1)
  })

  test('the mic fills the message for the learner to edit and never sends it', async () => {
    vi.mocked(recordWav).mockResolvedValue({ stop: async () => new Uint8Array(46) }) // a WAV header plus one sample
    const { api, user } = runTalk({ ...PUSH_TO_TALK, getVoiceStatus: async () => VOICE, transcribe: async () => ({ text: 'Bir çay lütfen' }) })
    const field = await screen.findByRole('textbox', { name: 'Your message' })
    const mic = await screen.findByRole('button', { name: /Speak/ })
    mic.focus()
    await user.keyboard('{Enter}')
    await vi.waitFor(() => expect(mic).toHaveAttribute('aria-pressed', 'true'))
    await user.keyboard('{Enter}')

    await vi.waitFor(() => expect(field).toHaveValue('Bir çay lütfen'))
    expect(api.calls.sendTalk).toHaveLength(0)
  })

  test('without speech input set up, the mic is a link to set it up', async () => {
    runTalk({ getVoiceStatus: async () => ({ ...VOICE, stt: 'not_installed', sttReady: false }) })
    await screen.findByRole('textbox', { name: 'Your message' })
    expect(await screen.findByRole('link', { name: 'Set up speech input' })).toHaveAttribute('href', '#settings/voice')
    expect(screen.queryByRole('button', { name: /Speak/ })).not.toBeInTheDocument()
  })
})

// Each listen() the conversation opens, answered by the test: a WAV is an utterance, null is silence until aborted.
// Mics opened over a reply, to hear the learner cut in, are kept apart in `overs`.
type Mic = { options: ListenOptions; hear(wav: Uint8Array | null): void; reject(error: unknown): void }
let mics: Mic[] = []
let overs: Mic[] = []
let played: HTMLMediaElement[] = []
const WAV = new Uint8Array(46)

describe('TalkStep hands-free', () => {
  beforeEach(() => {
    mics = []
    overs = []
    played = []
    vi.mocked(listen).mockImplementation(
      (options) =>
        new Promise((resolve, reject) => {
          ;(options.vad ? overs : mics).push({ options, hear: (wav) => resolve(wav as Uint8Array<ArrayBuffer> | null), reject })
          options.signal.addEventListener('abort', () => resolve(null), { once: true })
        }),
    )
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      played.push(this)
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.mocked(listen).mockReset()
  })

  const finishPlaying = () => act(() => void played.at(-1)?.dispatchEvent(new Event('ended')))
  const bar = () => screen.getByRole('region', { name: 'Hands-free speaking' })

  function handsFree(overrides: Partial<AllemniApi> = {}, init?: Parameters<typeof createFakeApi>[1]) {
    return runTalk(
      {
        getVoiceStatus: async () => VOICE,
        getVoiceSettings: async () => SETTINGS,
        speak: async ({ text }) => ({ url: `allemni-audio://clip/${encodeURIComponent(text)}.m4a` }),
        transcribe: async () => ({ text: 'Bir çay lütfen' }),
        ...overrides,
      },
      init,
    )
  }

  /** The tutor says the opening line, and the microphone opens after it. */
  async function untilListening() {
    await waitFor(() => expect(played).toHaveLength(1))
    finishPlaying()
    await waitFor(() => expect(mics).toHaveLength(1))
  }

  test('a full turn with no clicks: heard, sent, the reply spoken, then listening again', async () => {
    const { api } = handsFree()
    await untilListening()
    expect(screen.queryByRole('textbox', { name: 'Your message' })).not.toBeInTheDocument()
    expect(within(bar()).getByRole('status')).toHaveTextContent('Listening')
    expect(mics[0]?.options.endSilenceMs).toBe(1000)

    await act(async () => mics[0]?.hear(WAV))
    await waitFor(() => expect(api.calls.sendTalk).toHaveLength(1))
    expect(sent(api.calls.sendTalk)[0]).toMatchObject({ threadId: THREAD, text: 'Bir çay lütfen' })
    expect(await within(transcript()).findByText('Tabii, hemen geliyor.')).toBeInTheDocument()
    await waitFor(() => expect(within(bar()).getByRole('status')).toHaveTextContent('Ahmet speaking'))
    expect((api.calls.speak as SpeakInput[]).map((c) => c.text)).toEqual(['Merhaba! Ne içmek istersiniz?', 'Tabii, hemen geliyor.'])

    finishPlaying()
    await waitFor(() => expect(mics).toHaveLength(2))
    expect(within(bar()).getByRole('status')).toHaveTextContent('Listening')
    expect(within(bar()).getByText('Bir çay lütfen')).toHaveAttribute('lang', 'tr')
  })

  // A call: only the stricter cut-in mic is open while the reply plays.
  test('while the reply plays only the cut-in mic listens, and the bar says so', async () => {
    handsFree()
    await untilListening()
    await act(async () => mics[0]?.hear(WAV))
    await waitFor(() => expect(played).toHaveLength(2))
    await waitFor(() => expect(overs).toHaveLength(2))
    expect(mics).toHaveLength(1)
    expect(within(bar()).getByText('Speak any time to cut in.')).toBeInTheDocument()
  })

  test('speaking over the reply silences the Guru and sends what was said', async () => {
    const { api } = handsFree({
      transcribe: vi.fn().mockResolvedValueOnce({ text: 'Bir çay lütfen' }).mockResolvedValueOnce({ text: 'Bir dakika, şeker de' }),
    })
    await untilListening()
    await act(async () => mics[0]?.hear(WAV))
    await waitFor(() => expect(within(bar()).getByRole('status')).toHaveTextContent('Ahmet speaking'))
    await waitFor(() => expect(overs).toHaveLength(2))
    const over = overs[1]
    const pause = vi.mocked(HTMLMediaElement.prototype.pause)
    pause.mockClear()

    act(() => over?.options.onStart?.())
    expect(pause).toHaveBeenCalled()
    expect(within(bar()).getByRole('status')).toHaveTextContent('Hearing you')
    await act(async () => over?.hear(WAV))
    await waitFor(() => expect(api.calls.sendTalk).toHaveLength(2))
    expect(sent(api.calls.sendTalk)[1]).toMatchObject({ text: 'Bir dakika, şeker de' })
  })

  // Space still skips the reply at once.
  test('Space while the tutor speaks stops the reply and listens', async () => {
    const { user } = handsFree()
    await untilListening()
    await act(async () => mics[0]?.hear(WAV))
    await waitFor(() => expect(within(bar()).getByRole('status')).toHaveTextContent('Ahmet speaking'))
    const pause = vi.mocked(HTMLMediaElement.prototype.pause)
    pause.mockClear()
    await user.keyboard(' ')
    expect(pause).toHaveBeenCalled()
    await waitFor(() => expect(mics).toHaveLength(2))
    expect(within(bar()).getByRole('status')).toHaveTextContent('Listening')
  })

  // Review Focus 5.
  test('two quota errors stop at the error with Try again, and no third listen', async () => {
    const { api } = handsFree({ transcribe: async () => ({ text: null, reason: 'quota' }) })
    await untilListening()
    await act(async () => mics[0]?.hear(WAV))
    await waitFor(() => expect(mics).toHaveLength(2))
    await act(async () => mics[1]?.hear(WAV))
    expect(await within(bar()).findByRole('alert')).toHaveTextContent('over its ElevenLabs limit')
    expect(within(bar()).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 400))
    expect(mics).toHaveLength(2)
    expect(api.calls.sendTalk).toHaveLength(0)
  })

  test('finishing the conversation closes the microphone', async () => {
    const { user } = handsFree()
    await untilListening()
    await user.click(screen.getByRole('button', { name: 'Finish conversation' }))
    expect(mics[0]?.options.signal.aborted).toBe(true)
  })

  test('Type instead closes the microphone and puts the cursor in the message field', async () => {
    const { user } = handsFree()
    await untilListening()
    await user.click(within(bar()).getByRole('button', { name: 'Type instead' }))
    expect(mics[0]?.options.signal.aborted).toBe(true)
    expect(screen.getByRole('textbox', { name: 'Your message' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Talk hands-free' }))
    await waitFor(() => expect(mics).toHaveLength(2))
  })

  test('a refused microphone falls back to typing and says why', async () => {
    handsFree()
    await untilListening()
    await act(async () => mics[0]?.reject(new DOMException('no', 'NotAllowedError')))
    expect(await screen.findByText(/Microphone access is off/)).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Your message' })).toBeInTheDocument()
  })

  test('with hands-free off in Settings, the composer shows and the microphone stays closed', async () => {
    handsFree(PUSH_TO_TALK)
    await screen.findByRole('textbox', { name: 'Your message' })
    await act(async () => {})
    expect(screen.queryByRole('region', { name: 'Hands-free speaking' })).not.toBeInTheDocument()
    expect(listen).not.toHaveBeenCalled()
  })

  test('without speech input set up, the composer offers to set it up and the microphone stays closed', async () => {
    handsFree({ getVoiceStatus: async () => ({ ...VOICE, stt: 'not_installed', sttReady: false }) })
    expect(await screen.findByRole('link', { name: 'Set up speech input' })).toBeInTheDocument()
    expect(listen).not.toHaveBeenCalled()
  })

  test('Arabic: the bar reads in Arabic and the heard Turkish is dir="ltr" lang="tr"', async () => {
    handsFree({}, { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } })
    await untilListening()
    await act(async () => mics[0]?.hear(WAV))
    const region = await screen.findByRole('region', { name: 'التحدّث دون استخدام اليدين' })
    const heard = await within(region).findByText('Bir çay lütfen')
    expect(heard).toHaveAttribute('dir', 'ltr')
    expect(heard).toHaveAttribute('lang', 'tr')
  })
})
