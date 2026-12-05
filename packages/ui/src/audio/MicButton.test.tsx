import type { TranscribeDTO, VoiceStatusDTO } from '@allemni/contract'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createFakeApi, FAKE_USER } from '../test/fakeApi'
import { renderApp } from '../test/renderApp'
import { MicButton } from './MicButton'
import { encodeWav, recordWav, type RecordOptions } from './recordWav'

vi.mock('./recordWav', async (original) => ({ ...(await original<typeof import('./recordWav')>()), recordWav: vi.fn() }))

const READY: VoiceStatusDTO = { tts: { lang: 'tr', voice: 'Yelda', provider: 'mac' }, stt: 'ready', sttReady: true, download: null, autoplay: false, rate: 1 }
// A 44-byte header plus one PCM16 sample.
const WAV = encodeWav(new Float32Array([0.5]), 16_000)

let limit: (() => void) | undefined
const stop = vi.fn(async () => WAV)

beforeEach(() => {
  limit = undefined
  stop.mockClear()
  vi.mocked(recordWav).mockImplementation(async (opts: RecordOptions = {}) => {
    limit = opts.onLimit
    return { stop }
  })
})

afterEach(() => {
  history.replaceState(null, '', location.pathname)
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

function Harness() {
  const [heard, setHeard] = useState<string[]>([])
  return (
    <>
      <MicButton onText={(text) => setHeard((h) => [...h, text])} />
      <output aria-label="heard">{heard.join('|')}</output>
    </>
  )
}

function run(transcript: TranscribeDTO | (() => Promise<TranscribeDTO>), voice: VoiceStatusDTO = READY, init?: Parameters<typeof createFakeApi>[1]) {
  const api = createFakeApi(
    {
      getVoiceStatus: async () => voice,
      transcribe: typeof transcript === 'function' ? transcript : async () => transcript,
    },
    init,
  )
  return renderApp({ api, screens: { today: Harness } })
}

// Longer than the tap threshold, so the press counts as a hold.
const hold = () => new Promise((r) => setTimeout(r, 350))
const heard = () => screen.getByRole('status', { name: 'heard' })
const mic = () => screen.findByRole('button', { name: /Speak/ })

describe('MicButton', () => {
  test('without speech input set up it is a link that opens Settings → Voice', async () => {
    const { user } = run({ text: 'Merhaba' }, { ...READY, stt: 'model_missing', sttReady: false })
    const setUp = await screen.findByRole('link', { name: 'Set up speech input' })
    expect(setUp).toHaveAttribute('href', '#settings/voice')
    expect(screen.queryByRole('button', { name: /Speak/ })).not.toBeInTheDocument()
    await user.click(setUp)
    expect(await screen.findByRole('region', { name: 'Voice' })).toBeInTheDocument()
    expect(location.hash).toBe('#settings/voice')
  })

  test('Scribe works while whisper is missing: the mic shows', async () => {
    run({ text: 'Merhaba' }, { ...READY, stt: 'not_installed', sttReady: true })
    expect(await mic()).toBeInTheDocument()
  })

  test('over the ElevenLabs limit it says so, keeps the recording, and Try again sends the same audio', async () => {
    let calls = 0
    const { api, user } = run(async () => (++calls === 1 ? { text: null, reason: 'quota' } : { text: 'Merhaba', provider: 'elevenlabs' }))
    const button = await mic()
    button.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    await user.keyboard('{Enter}')
    expect(await screen.findByText(/Speech input is over its ElevenLabs limit/)).toBeInTheDocument()
    expect(heard()).toHaveTextContent('')

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(heard()).toHaveTextContent('Merhaba'))
    expect(api.calls.transcribe).toEqual([
      { audio: WAV, lang: 'tr' },
      { audio: WAV, lang: 'tr' },
    ])
    expect(recordWav).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })

  test('offline: the recording is kept for Try again', async () => {
    const { user } = run({ text: null, reason: 'offline' })
    const button = await mic()
    button.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    await user.keyboard('{Enter}')
    expect(await screen.findByText(/Couldn’t reach ElevenLabs/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  test('a new recording drops the kept one', async () => {
    const { user } = run({ text: null, reason: 'quota' })
    const button = await mic()
    button.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    await user.keyboard('{Enter}')
    await screen.findByRole('button', { name: 'Try again' })
    button.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })

  test('keyboard: Enter starts recording, Enter again stops and delivers the transcript', async () => {
    const { api, user } = run({ text: 'Merhaba' })
    const button = await mic()
    button.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    expect(recordWav).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/Recording/)).toBeInTheDocument()

    await user.keyboard('{Enter}')
    await waitFor(() => expect(heard()).toHaveTextContent('Merhaba'))
    expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(stop).toHaveBeenCalledTimes(1)
    expect(api.calls.transcribe).toEqual([{ audio: WAV, lang: 'tr' }])
  })

  test('keyboard: Space toggles too', async () => {
    const { user } = run({ text: 'Merhaba' })
    const button = await mic()
    button.focus()
    await user.keyboard(' ')
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    await user.keyboard(' ')
    await waitFor(() => expect(heard()).toHaveTextContent('Merhaba'))
  })

  test('press and hold records while the pointer is down', async () => {
    run({ text: 'Merhaba' })
    const button = await mic()
    fireEvent.pointerDown(button, { button: 0, pointerId: 1 })
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    await hold()
    fireEvent.pointerUp(button, { button: 0, pointerId: 1 })
    fireEvent.click(button, { detail: 1 })
    await waitFor(() => expect(heard()).toHaveTextContent('Merhaba'))
    expect(recordWav).toHaveBeenCalledTimes(1)
  })

  test('releasing before the microphone opens still stops and transcribes', async () => {
    let open: () => void = () => {}
    vi.mocked(recordWav).mockImplementation(() => new Promise((r) => (open = () => r({ stop }))))
    run({ text: 'Merhaba' })
    const button = await mic()
    fireEvent.pointerDown(button, { button: 0, pointerId: 1 })
    await hold()
    fireEvent.pointerUp(button, { button: 0, pointerId: 1 })
    await act(async () => open())
    await waitFor(() => expect(heard()).toHaveTextContent('Merhaba'))
  })

  test('a quick tap starts recording and the next tap stops it', async () => {
    run({ text: 'Merhaba' })
    const button = await mic()
    fireEvent.pointerDown(button, { button: 0, pointerId: 1 })
    fireEvent.pointerUp(button, { button: 0, pointerId: 1 })
    fireEvent.click(button, { detail: 1 })
    await act(async () => {})
    expect(button).toHaveAttribute('aria-pressed', 'true')
    expect(stop).not.toHaveBeenCalled()

    fireEvent.pointerDown(button, { button: 0, pointerId: 1 })
    fireEvent.pointerUp(button, { button: 0, pointerId: 1 })
    fireEvent.click(button, { detail: 1 })
    await waitFor(() => expect(heard()).toHaveTextContent('Merhaba'))
    expect(recordWav).toHaveBeenCalledTimes(1)
  })

  test('an empty transcript says it didn’t catch that and delivers nothing', async () => {
    const { user } = run({ text: '   ' })
    const button = await mic()
    button.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    await user.keyboard('{Enter}')
    expect(await screen.findByText(/Didn’t catch that/)).toBeInTheDocument()
    expect(heard()).toHaveTextContent('')
  })

  test('stopping before any sound arrived says it didn’t catch that and sends nothing', async () => {
    stop.mockResolvedValueOnce(encodeWav(new Float32Array(0), 48_000))
    const { api, user } = run({ text: 'Merhaba' })
    const button = await mic()
    button.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    await user.keyboard('{Enter}')
    expect(await screen.findByText(/Didn’t catch that/)).toBeInTheDocument()
    expect(api.calls.transcribe).toEqual([])
    expect(heard()).toHaveTextContent('')
  })

  test('denied microphone access says how to turn it on', async () => {
    vi.mocked(recordWav).mockRejectedValue(new DOMException('denied', 'NotAllowedError'))
    const { user } = run({ text: 'Merhaba' })
    const button = await mic()
    button.focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByText(/Microphone access is off/)).toBeInTheDocument()
    expect(button).toHaveAttribute('aria-pressed', 'false')
  })

  test('speech input that is not set up says so and links to setting it up', async () => {
    const { user } = run({ text: null, reason: 'not_ready' })
    const button = await mic()
    button.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    await user.keyboard('{Enter}')
    expect(await screen.findByText(/Speech input isn’t set up/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Set up speech input' })).toHaveAttribute('href', '#settings/voice')
  })

  test('hitting the recording limit stops and transcribes on its own', async () => {
    const { user } = run({ text: 'Merhaba' })
    const button = await mic()
    button.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    expect(vi.mocked(recordWav).mock.calls[0]?.[0]).toMatchObject({ maxSeconds: 30 })
    act(() => limit?.())
    await waitFor(() => expect(heard()).toHaveTextContent('Merhaba'))
    expect(stop).toHaveBeenCalledTimes(1)
  })

  test('Arabic UI: the button and errors read in Arabic', async () => {
    vi.mocked(recordWav).mockRejectedValue(new DOMException('denied', 'NotAllowedError'))
    const { user } = run({ text: 'Merhaba' }, READY, { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } })
    const button = await screen.findByRole('button', { name: /تحدّث/ })
    button.focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByText(/الميكروفون/)).toBeInTheDocument()
  })
})
