import type { NewNodeDTO, SentenceDTO, SessionDTO, VoiceStatusDTO } from '@allemni/contract'
import { act, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { encodeWav, listen } from '../../audio/recordWav'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { SessionRunner } from './SessionRunner'

vi.mock('../../audio/recordWav', async (original) => ({ ...(await original<typeof import('../../audio/recordWav')>()), listen: vi.fn() }))

const VOICE: VoiceStatusDTO = { tts: { lang: 'tr', voice: null, provider: 'mac' }, stt: 'not_installed', sttReady: false, download: null, autoplay: false, rate: 1 }

const node: NewNodeDTO = {
  nodeId: 'tr.a1.home',
  title: { en: 'At home', ar: 'في البيت' },
  type: 'can_do',
  level: 'A1',
  verified: true,
  explanation: null,
  examples: [],
  items: [
    { target: 'evde', gloss: { en: 'at home', ar: 'في البيت' }, audio: false },
    { target: 'okulda', gloss: { en: 'at school', ar: 'في المدرسة' }, audio: false },
  ],
}

const sentence = (id: number, text: string, translations: SentenceDTO['translations'], audio = false): SentenceDTO => ({
  id,
  text,
  translations,
  audio,
  url: `https://tatoeba.org/sentences/show/${id}`,
})

const SENTENCES = [
  sentence(4242, 'Evde kimse yok.', { en: 'Nobody is at home.', ar: 'لا أحد في البيت.' }, true),
  sentence(5151, 'Bu akşam evde misin?', { en: 'Are you home tonight?' }),
]

function runLesson(init?: Parameters<typeof createFakeApi>[1]) {
  const lesson: SessionDTO = { id: 'session-examples', totalMinutes: 5, goalMinutes: 20, empty: null, steps: [{ kind: 'new', minutes: 3, nodes: [node] }] }
  const api = createFakeApi({ startSession: async () => lesson, getVoiceStatus: async () => VOICE, findSentences: async () => SENTENCES }, init)
  return renderApp({ api, screens: { today: SessionRunner } })
}

describe('MoreExamples', () => {
  afterEach(() => vi.restoreAllMocks())

  test('asks Tatoeba for five sentences with the first item, each linking to its page', async () => {
    const { api } = runLesson()
    const section = await screen.findByRole('region', { name: 'More examples' })
    await within(section).findByText('Evde kimse yok.')
    expect(api.calls.findSentences).toEqual([{ phrase: 'evde', limit: 5 }])
    const links = within(section).getAllByRole('link', { name: /Tatoeba/ })
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://tatoeba.org/sentences/show/4242', 'https://tatoeba.org/sentences/show/5151'])
    expect(within(section).getByText('Nobody is at home.')).toHaveAttribute('lang', 'en')
  })

  test('in the Arabic UI the translation is Arabic, falls back to English, and the Turkish stays left-to-right', async () => {
    runLesson({ user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } })
    const section = await screen.findByRole('region', { name: 'أمثلة إضافية' })
    const turkish = await within(section).findByText('Evde kimse yok.')
    expect(turkish).toHaveAttribute('lang', 'tr')
    expect(turkish).toHaveAttribute('dir', 'ltr')
    expect(within(section).getByText('لا أحد في البيت.')).toHaveAttribute('lang', 'ar')
    expect(within(section).getByText('Are you home tonight?')).toHaveAttribute('lang', 'en')
  })

  test('a sentence with a recording plays it from Tatoeba through the audio scheme', async () => {
    const played: string[] = []
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      played.push(this.src)
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
    const { api, user } = runLesson()
    const row = (await screen.findByText('Evde kimse yok.')).closest('li') as HTMLElement
    expect(within((await screen.findByText('Bu akşam evde misin?')).closest('li') as HTMLElement).queryByRole('button')).not.toBeInTheDocument()

    await user.click(within(row).getByRole('button', { name: 'Play pronunciation' }))
    await waitFor(() => expect(played).toEqual(['allemni-audio://tatoeba/4242.mp3']))
    expect(api.calls.speak).toHaveLength(0)
  })

  test('nothing shows when Tatoeba has no sentence for the item', async () => {
    const lesson: SessionDTO = { id: 'session-none', totalMinutes: 5, goalMinutes: 20, empty: null, steps: [{ kind: 'new', minutes: 3, nodes: [node] }] }
    const api = createFakeApi({ startSession: async () => lesson, getVoiceStatus: async () => VOICE })
    renderApp({ api, screens: { today: SessionRunner } })
    await screen.findByRole('heading', { name: 'At home' })
    await waitFor(() => expect(api.calls.findSentences).toHaveLength(1))
    expect(screen.queryByRole('region', { name: 'More examples' })).not.toBeInTheDocument()
  })
})

describe('MoreExamples with the plan’s matched sentences', () => {
  test('shows the stored sentences without searching Tatoeba', async () => {
    const lesson: SessionDTO = { id: 'session-examples', totalMinutes: 5, goalMinutes: 20, empty: null, steps: [{ kind: 'new', minutes: 3, nodes: [node] }] }
    const stored = [sentence(77, 'Okulda kimse yok.', { en: 'Nobody is at school.' })]
    const api = createFakeApi({
      startSession: async () => lesson,
      getVoiceStatus: async () => VOICE,
      getLessonMedia: async () => ({ clips: [], sentences: stored }),
      findSentences: async () => SENTENCES,
    })
    renderApp({ api, screens: { today: SessionRunner } })
    const section = await screen.findByRole('region', { name: 'More examples' })
    await within(section).findByText('Okulda kimse yok.')
    expect(within(section).queryByText('Evde kimse yok.')).toBeNull()
    expect(api.calls.findSentences).toEqual([])
  })
})

describe('MoreExamples hands-free', () => {
  afterEach(() => vi.restoreAllMocks())

  test('when a sentence’s recording ends the mic opens for that sentence and compares what it heard', async () => {
    const element: { current: HTMLMediaElement | null } = { current: null }
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      element.current = this
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
    vi.mocked(listen).mockResolvedValue(encodeWav(new Float32Array(800), 16_000))
    const lesson: SessionDTO = { id: 'session-examples', totalMinutes: 5, goalMinutes: 20, empty: null, steps: [{ kind: 'new', minutes: 3, nodes: [node] }] }
    const api = createFakeApi({
      startSession: async () => lesson,
      getVoiceStatus: async () => ({ ...VOICE, stt: 'ready', sttReady: true }),
      findSentences: async () => SENTENCES,
      transcribe: async () => ({ text: 'Evde kimse yok' }),
    })
    const { user } = renderApp({ api, screens: { today: SessionRunner } })
    const row = (await screen.findByText('Evde kimse yok.')).closest('li') as HTMLElement

    await user.click(await within(row).findByRole('button', { name: 'Play pronunciation' }))
    expect(listen).not.toHaveBeenCalled()
    await act(() => void element.current?.dispatchEvent(new Event('ended')))

    expect(await within(row).findByText('Nice, that matches')).toBeInTheDocument()
    expect(listen).toHaveBeenCalledTimes(1)
    expect(vi.mocked(listen).mock.calls[0]?.[0]).toMatchObject({ endSilenceMs: 1000 })
  })
})
