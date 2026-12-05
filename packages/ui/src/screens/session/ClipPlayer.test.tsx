import type { ClipDTO } from '@allemni/contract'
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { listen } from '../../audio/recordWav'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { ClipPlayer, clipCue } from './ClipPlayer'
import { Shadowing } from './Shadowing'

vi.mock('../../audio/recordWav', async (original) => ({ ...(await original<typeof import('../../audio/recordWav')>()), listen: vi.fn() }))

const clip: ClipDTO = { videoId: 'abcDEF12345', title: 'Easy Turkish 12', startMs: 3_400, endMs: 5_200, text: 'Akşam evde ne yapıyorsun?', auto: false }

function run(init?: Parameters<typeof createFakeApi>[1]) {
  return renderApp({ api: createFakeApi({}, init), screens: { today: () => <ClipPlayer clip={clip} /> } })
}

const frame = () => document.querySelector('iframe')

describe('ClipPlayer', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    // React Query's online manager hears the same event; later tests need it back online.
    window.dispatchEvent(new Event('online'))
  })

  test('loads nothing from YouTube until Play clip is pressed, then plays the cue from its floored start to its ceiled end', async () => {
    const { user } = run()
    const play = await screen.findByRole('button', { name: 'Play clip' })
    expect(frame()).toBeNull()

    await user.click(play)
    const iframe = frame()
    expect(iframe).not.toBeNull()
    const src = new URL(iframe?.getAttribute('src') ?? '')
    expect(src.origin + src.pathname).toBe('https://www.youtube-nocookie.com/embed/abcDEF12345')
    expect(Object.fromEntries(src.searchParams)).toEqual({
      start: '3',
      end: '6',
      autoplay: '1',
      cc_load_policy: '1',
      cc_lang_pref: 'tr',
      rel: '0',
      playsinline: '1',
    })
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation')
    expect(iframe).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin')
    expect(iframe).toHaveAttribute('title', 'Easy Turkish 12')
  })

  test('Replay puts a fresh frame in place of the old one', async () => {
    const { user } = run()
    await user.click(await screen.findByRole('button', { name: 'Play clip' }))
    const first = frame()
    await user.click(screen.getByRole('button', { name: 'Replay' }))
    expect(frame()).not.toBeNull()
    expect(frame()).not.toBe(first)
  })

  // Review Focus 4: no internet means a sentence, not a broken frame.
  test('offline, the clip says it needs an internet connection and offers no player', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    run()
    expect(await screen.findByText('Clips need an internet connection')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Play clip' })).not.toBeInTheDocument()
    expect(frame()).toBeNull()
  })

  test('going offline after the page opened swaps the player for the notice', async () => {
    run()
    await screen.findByRole('button', { name: 'Play clip' })
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    act(() => {
      window.dispatchEvent(new Event('offline'))
    })
    expect(await screen.findByText('Clips need an internet connection')).toBeInTheDocument()
  })

  test('in the Arabic UI the Turkish caption stays left-to-right Turkish', async () => {
    run({ user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } })
    const caption = await screen.findByText(clip.text)
    expect(caption).toHaveAttribute('lang', 'tr')
    expect(caption).toHaveAttribute('dir', 'ltr')
    expect(screen.getByRole('button', { name: 'شغّل المقطع' })).toBeInTheDocument()
  })
})

describe('ClipPlayer hands-free', () => {
  afterEach(() => vi.useRealTimers())

  // The clip with the practice line under it, as the lesson and Watch show it.
  async function run(handsFree: boolean) {
    vi.mocked(listen).mockReset().mockImplementation(() => new Promise(() => {}))
    const settings = await createFakeApi().getVoiceSettings()
    const api = createFakeApi({
      getVoiceStatus: async () => ({ tts: { lang: 'tr', voice: null, provider: 'mac' }, stt: 'ready', sttReady: true, download: null, autoplay: false, rate: 1 }),
      getVoiceSettings: async () => ({ ...settings, handsFree }),
    })
    renderApp({
      api,
      screens: {
        today: () => (
          <>
            <ClipPlayer clip={clip} />
            <Shadowing expected={clip.text} lang="tr" cue={clipCue(clip)} />
          </>
        ),
      },
    })
    await screen.findByRole('button', { name: 'Say it' })
    const play = screen.getByRole('button', { name: 'Play clip' })
    // The frame sends no ended event, so the turn is timed from Play: the cue's length plus a second.
    vi.useFakeTimers()
    fireEvent.click(play)
  }

  test('“Your turn” shows once the cue has played, and the mic opens for it', async () => {
    await run(true)
    act(() => vi.advanceTimersByTime(5_200 - 3_400 + 1_000 - 1))
    expect(screen.queryByText('Your turn')).toBeNull()
    expect(listen).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(1))
    expect(screen.getByText('Your turn')).toBeInTheDocument()
    expect(listen).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Listening…')).toBeInTheDocument()
  })

  test('Replay starts the count again', async () => {
    await run(true)
    act(() => vi.advanceTimersByTime(2_000))
    fireEvent.click(screen.getByRole('button', { name: 'Replay' }))
    act(() => vi.advanceTimersByTime(2_000))
    expect(screen.queryByText('Your turn')).toBeNull()
    act(() => vi.advanceTimersByTime(800))
    expect(screen.getByText('Your turn')).toBeInTheDocument()
  })

  test('with hands-free off nothing prompts and the mic stays closed', async () => {
    await run(false)
    act(() => vi.advanceTimersByTime(10_000))
    expect(screen.queryByText('Your turn')).toBeNull()
    expect(listen).not.toHaveBeenCalled()
  })
})
