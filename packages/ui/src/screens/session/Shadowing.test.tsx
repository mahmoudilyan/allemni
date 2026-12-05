import type { ClipDTO, NewNodeDTO, SessionDTO, SourceDTO, TranscribeDTO, VoiceStatusDTO } from '@allemni/contract'
import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { encodeWav, recordWav } from '../../audio/recordWav'
import { createFakeApi } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { SessionRunner } from './SessionRunner'
import { Shadowing } from './Shadowing'

vi.mock('../../audio/recordWav', async (original) => ({ ...(await original<typeof import('../../audio/recordWav')>()), recordWav: vi.fn() }))

const READY: VoiceStatusDTO = { tts: { lang: 'tr', voice: null, provider: 'mac' }, stt: 'ready', sttReady: true, download: null, autoplay: false, rate: 1 }
// A 44-byte header plus one PCM16 sample.
const WAV = encodeWav(new Float32Array([0.5]), 16_000)

beforeEach(() => {
  vi.mocked(recordWav).mockImplementation(async () => ({ stop: async () => WAV }))
})

const node: NewNodeDTO = {
  nodeId: 'tr.a1.weather',
  title: { en: 'The weather' },
  type: 'can_do',
  level: 'A1',
  verified: true,
  explanation: null,
  examples: [],
  items: [{ target: 'hava', gloss: { en: 'weather' }, audio: false }],
}

const YOUTUBE = { id: '00000000-0000-4000-8000-000000000002', kind: 'youtube', title: 'Hava durumu', status: 'ready' } as SourceDTO
const CLIP: ClipDTO = { videoId: 'weather0001', title: 'Hava durumu', startMs: 1_000, endMs: 3_000, text: 'Bugün hava çok güzel', auto: false }

function runLesson(voice: VoiceStatusDTO, heard: TranscribeDTO) {
  const lesson: SessionDTO = { id: 'session-shadow', totalMinutes: 5, goalMinutes: 20, empty: null, steps: [{ kind: 'new', minutes: 3, nodes: [node] }] }
  const api = createFakeApi({
    startSession: async () => lesson,
    getVoiceStatus: async () => voice,
    listSources: async () => [YOUTUBE],
    findClips: async () => [CLIP],
    transcribe: async () => heard,
    // Push-to-talk: hands-free has its own tests in ClipPlayer and MoreExamples.
    getVoiceSettings: async () => ({ ...(await createFakeApi().getVoiceSettings()), handsFree: false }),
  })
  return renderApp({ api, screens: { today: SessionRunner } })
}

describe('Shadowing', () => {
  test('a near miss says Close, marks the missed word, and records nothing', async () => {
    const { api, user } = runLesson(READY, { text: 'bugün hava güzel' })
    const section = await screen.findByRole('region', { name: /Heard in real videos/ })
    const sayIt = await within(section).findByRole('button', { name: /Say it/ })
    await user.click(sayIt)
    await user.click(sayIt)

    expect(await within(section).findByText('Close — listen again for the highlighted words')).toBeInTheDocument()
    await waitFor(() => expect(api.calls.transcribe).toEqual([{ audio: WAV, lang: 'tr' }]))
    const missed = within(section).getByLabelText('çok, missed')
    expect(missed).toHaveTextContent('çok')
    expect(within(section).getByText('güzel')).not.toHaveAttribute('aria-label')
    expect(api.calls.completeNewNode).toHaveLength(0)
  })

  test('a full match says so, and a miss asks to try again', async () => {
    const { user } = runLesson(READY, { text: 'Bugün hava çok güzel' })
    const sayIt = await screen.findByRole('button', { name: /Say it/ })
    await user.click(sayIt)
    await user.click(sayIt)
    expect(await screen.findByText('Nice, that matches')).toBeInTheDocument()
  })

  test('a miss asks to try again', async () => {
    const { user } = runLesson(READY, { text: 'merhaba' })
    const sayIt = await screen.findByRole('button', { name: /Say it/ })
    await user.click(sayIt)
    await user.click(sayIt)
    expect(await screen.findByText('Try again')).toBeInTheDocument()
  })

  test('is hidden while speech input is not ready', async () => {
    runLesson({ ...READY, stt: 'model_missing', sttReady: false }, { text: '' })
    await screen.findByRole('button', { name: 'Play clip' })
    expect(screen.queryByRole('button', { name: /Say it/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Your turn: say it')).not.toBeInTheDocument()
  })

  test('on its own, without speech input set up, it offers the setup link instead of the mic', async () => {
    const api = createFakeApi({ getVoiceStatus: async () => ({ ...READY, stt: 'not_installed', sttReady: false }) })
    renderApp({ api, screens: { today: () => <Shadowing expected="Bugün hava çok güzel" lang="tr" /> } })
    expect(await screen.findByRole('link', { name: 'Set up speech input' })).toHaveAttribute('href', '#settings/voice')
    expect(screen.queryByRole('button', { name: /Say it/ })).not.toBeInTheDocument()
  })
})
