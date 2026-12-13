import type { TranscribeDTO, VoiceStatusDTO } from '@allemni/contract'
import { act, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createFakeApi } from '../test/fakeApi'
import { renderApp } from '../test/renderApp'
import { listen, type ListenOptions } from './recordWav'
import { useAudio } from './useAudio'
import { useHandsFree, type HandsFreeReply } from './useHandsFree'

vi.mock('./recordWav', async (original) => ({ ...(await original<typeof import('./recordWav')>()), listen: vi.fn() }))

const VOICE: VoiceStatusDTO = { tts: { lang: 'tr', voice: 'Yelda', provider: 'mac' }, stt: 'ready', sttReady: true, download: null, autoplay: false, rate: 1 }
const WAV = new Uint8Array(46)

// Each listen() the hook opens, answered by the test: a WAV is an utterance, null is silence until aborted.
let mics: { options: ListenOptions; hear(wav: Uint8Array | null): void; reject(error: unknown): void }[] = []
let played: HTMLMediaElement[] = []

beforeEach(() => {
  mics = []
  played = []
  vi.mocked(listen).mockImplementation(
    (options) =>
      new Promise((resolve, reject) => {
        mics.push({ options, hear: (wav) => resolve(wav as Uint8Array<ArrayBuffer> | null), reject })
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

function Harness(p: { onUtterance(text: string): Promise<HandsFreeReply | null>; speakReplies?: boolean; bargeIn?: boolean }) {
  const handsFree = useHandsFree({
    lang: 'tr',
    endSilenceMs: 1500,
    speakReplies: p.speakReplies ?? true,
    bargeIn: p.bargeIn,
    onUtterance: p.onUtterance,
  })
  const audio = useAudio()
  return (
    <>
      <output aria-label="state">{handsFree.state}</output>
      <output aria-label="error">{handsFree.error ?? ''}</output>
      <output aria-label="heard">{handsFree.heard ?? ''}</output>
      <button onClick={() => handsFree.start('Merhaba! Ne içmek istersiniz?')}>start</button>
      <button onClick={handsFree.pause}>pause</button>
      <button onClick={handsFree.resume}>resume</button>
      <button onClick={handsFree.stop}>stop</button>
      <button onClick={() => void audio.play('Günaydın')}>other clip</button>
    </>
  )
}

function run(
  opts: {
    transcribe?: () => Promise<TranscribeDTO>
    onUtterance?(text: string): Promise<HandsFreeReply | null>
    speakReplies?: boolean
    bargeIn?: boolean
  } = {},
) {
  const onUtterance = vi.fn(opts.onUtterance ?? (async () => ({ text: 'Tabii, hemen geliyor.', last: false })))
  const api = createFakeApi({
    getVoiceStatus: async () => VOICE,
    speak: async ({ text }) => ({ url: `allemni-audio://clip/${encodeURIComponent(text)}.m4a` }),
    transcribe: opts.transcribe ?? (async () => ({ text: 'Bir çay lütfen' })),
  })
  const rendered = renderApp({ api, screens: { today: () => <Harness onUtterance={onUtterance} speakReplies={opts.speakReplies} bargeIn={opts.bargeIn} /> } })
  return { ...rendered, onUtterance }
}

const state = () => screen.getByRole('status', { name: 'state' })
const finishPlaying = () => act(() => void played.at(-1)?.dispatchEvent(new Event('ended')))

async function startListening(user: ReturnType<typeof run>['user']) {
  await screen.findByRole('button', { name: 'start' })
  // The voice status must load first, or the opening line has no voice to play in.
  await act(async () => {})
  await user.click(screen.getByRole('button', { name: 'start' }))
  await waitFor(() => expect(played).toHaveLength(1))
  finishPlaying()
  await waitFor(() => expect(mics).toHaveLength(1))
  expect(state()).toHaveTextContent('listening')
}

describe('useHandsFree', () => {
  test('a full turn: the tutor’s opening is spoken, the heard turn is sent, the reply is spoken, then it listens again', async () => {
    const { api, user, onUtterance } = run()
    await startListening(user)
    expect(api.calls.speak[0]).toEqual({ text: 'Merhaba! Ne içmek istersiniz?', lang: 'tr' })
    expect(mics[0]?.options.endSilenceMs).toBe(1500)

    act(() => mics[0]?.options.onStart?.())
    expect(state()).toHaveTextContent('hearing')
    await act(async () => mics[0]?.hear(WAV))

    await waitFor(() => expect(onUtterance).toHaveBeenCalledWith('Bir çay lütfen'))
    expect(api.calls.transcribe).toEqual([{ audio: WAV, lang: 'tr' }])
    expect(screen.getByRole('status', { name: 'heard' })).toHaveTextContent('Bir çay lütfen')
    await waitFor(() => expect(state()).toHaveTextContent('speaking'))
    expect(api.calls.speak[1]).toEqual({ text: 'Tabii, hemen geliyor.', lang: 'tr' })

    expect(mics).toHaveLength(1)
    finishPlaying()
    await waitFor(() => expect(mics).toHaveLength(2))
    expect(state()).toHaveTextContent('listening')
  })

  // Review Focus 1: the mic never hears the app's own voice.
  test('the mic stays closed while any clip plays, and opens 300 ms after it ends', async () => {
    const { user } = run()
    await screen.findByRole('button', { name: 'start' })
    await act(async () => {})
    await user.click(screen.getByRole('button', { name: 'other clip' }))
    await waitFor(() => expect(played).toHaveLength(1))

    await user.click(screen.getByRole('button', { name: 'start' }))
    await waitFor(() => expect(played).toHaveLength(2))
    finishPlaying()
    const ended = performance.now()
    await waitFor(() => expect(mics).toHaveLength(1))
    expect(performance.now() - ended).toBeGreaterThanOrEqual(290)
  })

  test('a clip started while listening closes the mic until the clip ends', async () => {
    const { user } = run()
    await startListening(user)
    await user.click(screen.getByRole('button', { name: 'other clip' }))
    await waitFor(() => expect(mics[0]?.options.signal.aborted).toBe(true))
    expect(mics).toHaveLength(1)
    finishPlaying()
    await waitFor(() => expect(mics).toHaveLength(2))
  })

  test('with replies not spoken, it listens again as soon as the reply is in', async () => {
    const { api, user } = run({ speakReplies: false })
    await screen.findByRole('button', { name: 'start' })
    await act(async () => {})
    await user.click(screen.getByRole('button', { name: 'start' }))
    await waitFor(() => expect(mics).toHaveLength(1))
    await act(async () => mics[0]?.hear(WAV))
    await waitFor(() => expect(mics).toHaveLength(2))
    expect(api.calls.speak).toHaveLength(0)
  })

  test('the last reply is spoken, then hands-free turns off', async () => {
    const { user } = run({ onUtterance: async () => ({ text: 'Görüşürüz!', last: true }) })
    await startListening(user)
    await act(async () => mics[0]?.hear(WAV))
    await waitFor(() => expect(played).toHaveLength(2))
    finishPlaying()
    await waitFor(() => expect(state()).toHaveTextContent('off'))
    expect(mics).toHaveLength(1)
  })

  // Review Focus 5: a quota or a lost connection pauses hands-free instead of spinning.
  test('two failed transcriptions in a row stop at an error, with no third listen; resume tries again', async () => {
    const { user } = run({ transcribe: async () => ({ text: null, reason: 'quota' }) })
    await startListening(user)
    await act(async () => mics[0]?.hear(WAV))
    await waitFor(() => expect(mics).toHaveLength(2))
    await act(async () => mics[1]?.hear(WAV))

    await waitFor(() => expect(state()).toHaveTextContent('error'))
    expect(screen.getByRole('status', { name: 'error' })).toHaveTextContent('quota')
    await new Promise((r) => setTimeout(r, 400))
    expect(mics).toHaveLength(2)

    await user.click(screen.getByRole('button', { name: 'resume' }))
    await waitFor(() => expect(mics).toHaveLength(3))
    expect(screen.getByRole('status', { name: 'error' })).toBeEmptyDOMElement()
  })

  test('a key ElevenLabs refuses stops at once: another try can’t work', async () => {
    const { user } = run({ transcribe: async () => ({ text: null, reason: 'bad_key' }) })
    await startListening(user)
    await act(async () => mics[0]?.hear(WAV))
    await waitFor(() => expect(state()).toHaveTextContent('error'))
    expect(screen.getByRole('status', { name: 'error' })).toHaveTextContent('bad_key')
  })

  test('a refused microphone turns hands-free off with the denied error', async () => {
    const { user } = run()
    await startListening(user)
    await act(async () => mics[0]?.reject(new DOMException('no', 'NotAllowedError')))
    await waitFor(() => expect(state()).toHaveTextContent('off'))
    expect(screen.getByRole('status', { name: 'error' })).toHaveTextContent('denied')
  })

  test('pause closes the mic and resume opens it again; stop turns it off', async () => {
    const { user } = run()
    await startListening(user)
    await user.click(screen.getByRole('button', { name: 'pause' }))
    expect(state()).toHaveTextContent('paused')
    expect(mics[0]?.options.signal.aborted).toBe(true)

    await user.click(screen.getByRole('button', { name: 'resume' }))
    await waitFor(() => expect(mics).toHaveLength(2))
    await user.click(screen.getByRole('button', { name: 'stop' }))
    expect(state()).toHaveTextContent('off')
    expect(mics[1]?.options.signal.aborted).toBe(true)
  })

  test('stop while the tutor speaks silences the reply', async () => {
    const { user } = run()
    await startListening(user)
    await act(async () => mics[0]?.hear(WAV))
    await waitFor(() => expect(state()).toHaveTextContent('speaking'))
    const pause = vi.mocked(HTMLMediaElement.prototype.pause)
    pause.mockClear()
    await user.click(screen.getByRole('button', { name: 'stop' }))
    expect(pause).toHaveBeenCalled()
    expect(state()).toHaveTextContent('off')
  })

  test('the window in the background for 30 s closes the mic', async () => {
    const { user } = run()
    await startListening(user)
    vi.useFakeTimers()
    try {
      act(() => void window.dispatchEvent(new Event('blur')))
      act(() => vi.advanceTimersByTime(29_000))
      expect(state()).toHaveTextContent('listening')
      act(() => vi.advanceTimersByTime(1_000))
      expect(state()).toHaveTextContent('paused')
      expect(mics[0]?.options.signal.aborted).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  test('leaving the screen aborts the listen', async () => {
    const { user, unmount } = run()
    await startListening(user)
    unmount()
    expect(mics[0]?.options.signal.aborted).toBe(true)
  })

  describe('barge-in', () => {
    // Says the opening with the mic open over it, then returns the listen opened over the reply.
    async function speaking(user: ReturnType<typeof run>['user']) {
      await screen.findByRole('button', { name: 'start' })
      await act(async () => {})
      await user.click(screen.getByRole('button', { name: 'start' }))
      await waitFor(() => expect(mics).toHaveLength(1))
      expect(state()).toHaveTextContent('speaking')
      const over = mics[0]
      if (!over) throw new Error('no mic over the reply')
      return over
    }

    test('the mic listens over the reply with a stricter detector', async () => {
      const { user } = run({ bargeIn: true })
      const over = await speaking(user)
      expect(over.options.vad).toEqual({ startDb: 20, startMs: 300 })
      expect(over.options.signal.aborted).toBe(false)
    })

    test('speaking over the reply silences it at once and the words are the next turn', async () => {
      const { api, user, onUtterance } = run({ bargeIn: true })
      const over = await speaking(user)
      await waitFor(() => expect(played).toHaveLength(1))
      const pauses = vi.mocked(HTMLMediaElement.prototype.pause).mock.calls.length

      act(() => over.options.onStart?.())
      expect(state()).toHaveTextContent('hearing')
      expect(vi.mocked(HTMLMediaElement.prototype.pause).mock.calls.length).toBeGreaterThan(pauses)

      await act(async () => over.hear(WAV))
      await waitFor(() => expect(onUtterance).toHaveBeenCalledWith('Bir çay lütfen'))
      expect(api.calls.transcribe).toEqual([{ audio: WAV, lang: 'tr' }])
    })

    test('a reply that ends with no one cutting in closes that mic and opens the ordinary one', async () => {
      const { user } = run({ bargeIn: true })
      const over = await speaking(user)
      await waitFor(() => expect(played).toHaveLength(1))
      finishPlaying()
      await waitFor(() => expect(over.options.signal.aborted).toBe(true))
      await waitFor(() => expect(mics).toHaveLength(2))
      expect(mics[1]?.options.vad).toBeUndefined()
      expect(state()).toHaveTextContent('listening')
    })

    test('stop during the reply closes the mic over it', async () => {
      const { user } = run({ bargeIn: true })
      const over = await speaking(user)
      await user.click(screen.getByRole('button', { name: 'stop' }))
      expect(state()).toHaveTextContent('off')
      expect(over.options.signal.aborted).toBe(true)
    })

    test('the closing line is said whole, with no mic over it', async () => {
      const { user } = run({ bargeIn: true, onUtterance: async () => ({ text: 'Görüşürüz!', last: true }) })
      const over = await speaking(user)
      await waitFor(() => expect(played).toHaveLength(1))
      finishPlaying()
      await waitFor(() => expect(mics).toHaveLength(2))
      await act(async () => mics[1]?.hear(WAV))
      await waitFor(() => expect(played).toHaveLength(2))
      expect(mics).toHaveLength(2)
      finishPlaying()
      await waitFor(() => expect(state()).toHaveTextContent('off'))
      expect(over.options.signal.aborted).toBe(true)
    })
  })
})
