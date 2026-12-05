import { ApiError, type ClipDTO, type NewNodeDTO, type SessionDTO, type SourceDTO, type VoiceStatusDTO } from '@allemni/contract'
import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { createFakeApi } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { SessionRunner } from './SessionRunner'

const VOICE: VoiceStatusDTO = { tts: { lang: 'tr', voice: null, provider: 'mac' }, stt: 'not_installed', sttReady: false, download: null, autoplay: false, rate: 1 }

const node: NewNodeDTO = {
  nodeId: 'tr.a1.grammar.locative',
  title: { en: 'At home, at school' },
  type: 'grammar',
  level: 'A1',
  verified: true,
  explanation: null,
  examples: [{ target: 'Evde misin?', gloss: { en: 'Are you at home?' }, audio: false }],
  items: [
    { target: 'evde', gloss: { en: 'at home' }, audio: false },
    { target: 'okulda', gloss: { en: 'at school' }, audio: false },
    { target: 'evde', gloss: { en: 'at home' }, audio: false },
    { target: 'işte', gloss: { en: 'at work' }, audio: false },
  ],
}

const YOUTUBE: SourceDTO = {
  id: '00000000-0000-4000-8000-000000000001',
  kind: 'youtube',
  title: 'Easy Turkish',
  uri: 'https://www.youtube.com/@easyturkish',
  language: 'tr',
  planId: null,
  items: 40,
  embedded: 40,
  status: 'ready',
  error: null,
  note: { listed: 3, withCaptions: 3 },
  license: null,
  createdAt: '2026-11-12T09:00:00.000Z',
}

const clip = (videoId: string, text: string, startMs = 3_400): ClipDTO => ({ videoId, title: `Video ${videoId}`, startMs, endMs: startMs + 1_800, text, auto: false })

const youtube = (id: number, over: Partial<SourceDTO>): SourceDTO => ({ ...YOUTUBE, id: `00000000-0000-4000-8000-00000000010${id}`, ...over })

function runLesson(api: Partial<Parameters<typeof createFakeApi>[0]>, surface?: 'desktop' | 'phone') {
  const lesson: SessionDTO = { id: 'session-clips', totalMinutes: 5, goalMinutes: 20, empty: null, steps: [{ kind: 'new', minutes: 3, nodes: [node] }] }
  return renderApp({
    api: createFakeApi({ startSession: async () => lesson, getVoiceStatus: async () => VOICE, ...api }),
    screens: { today: SessionRunner, library: () => <p>Library screen</p> },
    surface,
  })
}

const clipsSection = () => screen.findByRole('region', { name: /Heard in real videos/ })

describe('RealClips', () => {
  test('asks for clips of the first two distinct items and shows each clip once, with no frame before a click', async () => {
    const byPhrase: Record<string, ClipDTO[]> = {
      evde: [clip('vidA0000001', 'Akşam evde ne yapıyorsun?'), clip('vidB0000001', 'Bugün evde kalıyorum.')],
      okulda: [clip('vidA0000001', 'Akşam evde ne yapıyorsun?')],
    }
    const { api, user } = runLesson({ listSources: async () => [YOUTUBE], findClips: async ({ phrase }) => byPhrase[phrase] ?? [] })

    const section = await screen.findByRole('region', { name: /Heard in real videos/ })
    await waitFor(() => expect(within(section).getAllByRole('button', { name: 'Play clip' })).toHaveLength(2))
    expect(api.calls.findClips).toEqual([
      { phrase: 'evde', limit: 3 },
      { phrase: 'okulda', limit: 3 },
    ])
    expect(document.querySelector('iframe')).toBeNull()

    await user.click(within(section).getAllByRole('button', { name: 'Play clip' })[1] as HTMLElement)
    const src = new URL(document.querySelector('iframe')?.getAttribute('src') ?? '')
    expect(src.pathname).toBe('/embed/vidB0000001')
    expect(src.searchParams.get('start')).toBe('3')
    expect(src.searchParams.get('end')).toBe('6')
  })

  test('shows at most three clips', async () => {
    const many = ['vid00000001', 'vid00000002', 'vid00000003', 'vid00000004'].map((id) => clip(id, 'Evde.'))
    runLesson({ listSources: async () => [YOUTUBE], findClips: async () => many })
    const section = await screen.findByRole('region', { name: /Heard in real videos/ })
    await waitFor(() => expect(within(section).getAllByRole('button', { name: 'Play clip' })).toHaveLength(3))
  })

  test('with no YouTube source it offers the suggested channels in one click, then shows them indexing', async () => {
    let sources: SourceDTO[] = []
    const { api, user } = runLesson({
      listSources: async () => sources,
      addSuggestedChannels: async () => {
        sources = [1, 2, 3].map((id) => youtube(id, { status: 'indexing', items: 0, note: null }))
        return sources
      },
    })
    const section = await clipsSection()
    expect(within(section).getByText(/See native speakers say this/)).toBeInTheDocument()
    expect(api.calls.findClips).toHaveLength(0)

    await user.click(within(section).getByRole('button', { name: 'Add suggested channels' }))
    expect(api.calls.addSuggestedChannels).toEqual([{ level: 'A2' }])
    expect(await within(section).findByText('Indexing 3 channels…')).toBeInTheDocument()
  })

  test('"Choose your own" opens the Library', async () => {
    const { user } = runLesson({ listSources: async () => [] })
    await user.click(within(await clipsSection()).getByRole('button', { name: 'Choose your own' }))
    expect(await screen.findByText('Library screen')).toBeInTheDocument()
  })

  test('without yt-dlp it shows the install command and checks again (Review Focus 5)', async () => {
    const waiting = [youtube(1, { status: 'failed', error: 'yt_dlp_missing', items: 0, note: null })]
    const { api, user } = runLesson({
      listSources: async () => waiting,
      addSuggestedChannels: async () => {
        throw new ApiError('not_ready', 'yt_dlp_missing')
      },
    })
    const section = await clipsSection()
    expect(await within(section).findByText('Install yt-dlp to see real clips:')).toBeInTheDocument()
    expect(within(section).getByText('brew install yt-dlp')).toHaveAttribute('dir', 'ltr')
    await user.click(within(section).getByRole('button', { name: 'Check again' }))
    await waitFor(() => expect(api.calls.addSuggestedChannels).toHaveLength(1))
    expect(within(section).getByText('Install yt-dlp to see real clips:')).toBeInTheDocument()
    expect(within(section).queryByRole('alert')).toBeNull()
  })

  test('an add that finds yt-dlp missing switches to the install hint', async () => {
    const { user } = runLesson({
      listSources: async () => [],
      addSuggestedChannels: async () => {
        throw new ApiError('not_ready', 'yt_dlp_missing')
      },
    })
    const section = await clipsSection()
    await user.click(within(section).getByRole('button', { name: 'Add suggested channels' }))
    expect(await within(section).findByText('Install yt-dlp to see real clips:')).toBeInTheDocument()
  })

  test('channels that failed (offline) say so and try again (Review Focus 5)', async () => {
    const failed = [1, 2].map((id) => youtube(id, { status: 'failed', error: 'yt_dlp_failed', items: 0, note: null }))
    const { api, user } = runLesson({ listSources: async () => failed })
    const section = await clipsSection()
    expect(await within(section).findByText('Couldn’t get captions from 2 channels.')).toBeInTheDocument()
    await user.click(within(section).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(api.calls.addSuggestedChannels).toEqual([{ level: 'A2' }]))
  })

  test('on the phone it explains clips without the Mac-only actions', async () => {
    runLesson({ listSources: async () => [] }, 'phone')
    const section = await clipsSection()
    expect(within(section).getByText(/See native speakers say this/)).toBeInTheDocument()
    expect(within(section).queryByRole('button')).toBeNull()
  })

  test('with a YouTube source but no matching cue, it says there are no clips for this phrase yet', async () => {
    runLesson({ listSources: async () => [YOUTUBE], findClips: async () => [] })
    expect(await screen.findByText('No clips for this phrase yet')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Play clip' })).not.toBeInTheDocument()
  })
})

describe('RealClips with the plan’s matched clips', () => {
  test('shows the stored picks at once, naming the phrases heard, without searching or asking for channels', async () => {
    const matched = [{ ...clip('vidA0000001', 'Evde kimse yok.'), phrase: 'evde' }, { ...clip('vidB0000001', 'Okulda kimse yok.'), phrase: 'okulda' }]
    const { api } = runLesson({ getLessonMedia: async () => ({ clips: matched, sentences: [] }), listSources: async () => [] })
    const section = await clipsSection()
    await waitFor(() => expect(within(section).getAllByRole('button', { name: 'Play clip' })).toHaveLength(2))
    expect(within(section).getByRole('heading', { level: 3 })).toHaveTextContent('Heard in real videos · evde, okulda')
    expect(api.calls.getLessonMedia).toEqual([{ nodeId: 'tr.a1.grammar.locative' }])
    expect(api.calls.findClips).toEqual([])
    expect(within(section).queryByRole('button', { name: 'Add suggested channels' })).toBeNull()
  })

  test('with nothing stored for the topic, searches the channels live as before', async () => {
    const { api } = runLesson({ listSources: async () => [YOUTUBE], findClips: async () => [clip('vidA0000001', 'Evde kimse yok.')] })
    const section = await clipsSection()
    await waitFor(() => expect(within(section).getAllByRole('button', { name: 'Play clip' })).toHaveLength(1))
    expect(api.calls.findClips).not.toEqual([])
  })
})
