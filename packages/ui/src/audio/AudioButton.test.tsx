import type { VoiceSettingsDTO, VoiceStatusDTO } from '@allemni/contract'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createFakeApi, FAKE_USER } from '../test/fakeApi'
import { renderApp } from '../test/renderApp'
import { AudioButton } from './AudioButton'

const VOICE: VoiceStatusDTO = { tts: { lang: 'tr', voice: 'Yelda', provider: 'mac' }, stt: 'not_installed', sttReady: false, download: null, autoplay: false, rate: 1 }
const CLIP = 'allemni-audio://clip/' + 'a'.repeat(64) + '.m4a'

let played: HTMLMediaElement[] = []

beforeEach(() => {
  played = []
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    played.push(this)
    return Promise.resolve()
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

function run(voice: VoiceStatusDTO, ui: () => React.ReactNode, init?: Parameters<typeof createFakeApi>[1]) {
  const api = createFakeApi({ getVoiceStatus: async () => voice, speak: async () => ({ url: CLIP }) }, init)
  return renderApp({ api, screens: { today: () => <>{ui()}</> } })
}

describe('AudioButton', () => {
  test('is hidden when no voice is installed for the target language', async () => {
    const { api } = run({ ...VOICE, tts: { lang: 'tr', voice: null, provider: 'mac' } }, () => <AudioButton text="çay" />)
    await waitFor(() => expect(api.calls.getVoiceStatus).toHaveLength(1))
    await act(async () => {})
    expect(screen.queryByRole('button', { name: 'Play pronunciation' })).not.toBeInTheDocument()
  })

  test('two plays of the same text ask for the clip once and play it twice at the chosen speed', async () => {
    const { api, user } = run({ ...VOICE, rate: 0.75 }, () => <AudioButton text="çay" />)
    const button = await screen.findByRole('button', { name: 'Play pronunciation' })
    expect(button).toHaveAttribute('aria-pressed', 'false')

    await user.click(button)
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    expect(played[0]?.src).toBe(CLIP)
    expect(played[0]?.playbackRate).toBe(0.75)

    act(() => {
      played[0]?.dispatchEvent(new Event('ended'))
    })
    expect(button).toHaveAttribute('aria-pressed', 'false')

    await user.click(button)
    await waitFor(() => expect(played).toHaveLength(2))
    expect(api.calls.speak).toEqual([{ text: 'çay', lang: 'tr' }])
  })

  test('the wide button with a key hint says Play, then Stop while it plays, with its pressed state', async () => {
    const { user } = run(VOICE, () => <AudioButton text="çay" shortcut="R" />)
    const button = await screen.findByRole('button', { name: 'Play pronunciation' })
    expect(button).toHaveTextContent(/^PlayR$/)
    expect(button).toHaveAttribute('aria-keyshortcuts', 'R')
    await user.click(button)
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    expect(button).toHaveTextContent(/^StopR$/)
    await user.click(button)
    expect(button).toHaveTextContent(/^PlayR$/)
  })

  test('the round button stays an icon with its label', async () => {
    run(VOICE, () => <AudioButton text="çay" />)
    const button = await screen.findByRole('button', { name: 'Play pronunciation' })
    expect(button).toHaveTextContent(/^$/)
  })

  test('a missing clip plays nothing and does not error', async () => {
    const api = createFakeApi({ getVoiceStatus: async () => VOICE, speak: async () => ({ url: null, reason: 'failed' }) })
    const { user } = renderApp({ api, screens: { today: () => <AudioButton text="çay" /> } })
    const button = await screen.findByRole('button', { name: 'Play pronunciation' })
    await user.click(button)
    await waitFor(() => expect(api.calls.speak).toHaveLength(1))
    expect(played).toHaveLength(0)
    expect(button).toHaveAttribute('aria-pressed', 'false')
  })

  test('pressing it while playing stops the clip', async () => {
    const { user } = run(VOICE, () => <AudioButton text="çay" />)
    const button = await screen.findByRole('button', { name: 'Play pronunciation' })
    await user.click(button)
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    await user.click(button)
    expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled()
  })

  test('autoPlay plays on show only when the learner turned autoplay on', async () => {
    const off = run(VOICE, () => <AudioButton text="çay" autoPlay />)
    await screen.findByRole('button', { name: 'Play pronunciation' })
    await act(async () => {})
    expect(off.api.calls.speak).toHaveLength(0)
    off.unmount()

    run({ ...VOICE, autoplay: true }, () => <AudioButton text="çay" autoPlay />)
    await waitFor(() => expect(played).toHaveLength(1))
  })

  test('a blocked autoplay leaves the button idle', async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(new DOMException('blocked', 'NotAllowedError'))
    run({ ...VOICE, autoplay: true }, () => <AudioButton text="çay" autoPlay />)
    const button = await screen.findByRole('button', { name: 'Play pronunciation' })
    await act(async () => {})
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'false'))
  })

  test('text too long to speak gets no button', async () => {
    run(VOICE, () => (
      <>
        <AudioButton text={'a'.repeat(501)} />
        <AudioButton text="çay" />
      </>
    ))
    expect(await screen.findAllByRole('button', { name: 'Play pronunciation' })).toHaveLength(1)
  })

  test('a text with no words left to say gets no button', async () => {
    run(VOICE, () => (
      <>
        <AudioButton text="-lar / -ler" />
        <AudioButton text="kitap (كتاب)" />
      </>
    ))
    expect(await screen.findAllByRole('button', { name: 'Play pronunciation' })).toHaveLength(1)
  })

  test('Arabic UI names the button in Arabic', async () => {
    run(VOICE, () => <AudioButton text="çay" />, { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } })
    expect(await screen.findByRole('button', { name: 'استمع إلى النطق' })).toBeInTheDocument()
  })

  test('the playing state is shared, so only one clip plays at a time', async () => {
    run(VOICE, () => (
      <>
        <AudioButton text="çay" />
        <AudioButton text="su" />
      </>
    ))
    const [tea, water] = (await screen.findAllByRole('button', { name: 'Play pronunciation' })) as [HTMLElement, HTMLElement]
    fireEvent.click(tea)
    await waitFor(() => expect(tea).toHaveAttribute('aria-pressed', 'true'))
    fireEvent.click(water)
    await waitFor(() => expect(water).toHaveAttribute('aria-pressed', 'true'))
    expect(tea).toHaveAttribute('aria-pressed', 'false')
  })

  test('a clip with the speed already in it (Google) plays at 1×, whatever the speed setting', async () => {
    const api = createFakeApi({ getVoiceStatus: async () => ({ ...VOICE, rate: 0.75 }), speak: async () => ({ url: CLIP, paced: true }) })
    const { user } = renderApp({ api, screens: { today: () => <AudioButton text="çay" /> } })
    await user.click(await screen.findByRole('button', { name: 'Play pronunciation' }))
    await waitFor(() => expect(played).toHaveLength(1))
    expect(played[0]?.playbackRate).toBe(1)
  })

  test('changing the speech speed drops the kept clips, so the next play asks for one at the new speed', async () => {
    let voice: VoiceStatusDTO = { ...VOICE, tts: { lang: 'tr', voice: 'tr-TR-Wavenet-A', provider: 'google' } }
    const api = createFakeApi({
      getVoiceStatus: async () => voice,
      speak: async () => ({ url: CLIP, paced: true }),
      updateSettings: async (i) => {
        voice = { ...voice, rate: i.voiceRate ?? voice.rate }
        return FAKE_USER
      },
    })
    const { user } = renderApp({ api, screens: { today: () => <AudioButton text="çay" /> } })
    await user.click(await screen.findByRole('button', { name: 'Play pronunciation' }))
    await waitFor(() => expect(api.calls.speak).toHaveLength(1))

    const nav = await screen.findByRole('navigation')
    await user.click(within(nav).getByRole('button', { name: 'Settings' }))
    await user.click(await within(screen.getByRole('main')).findByRole('button', { name: 'Voice' }))
    const speed = await screen.findByRole('radiogroup', { name: 'Speech speed' })
    await user.click(within(speed).getByRole('radio', { name: 'Slower' }))
    await waitFor(() => expect(api.calls.updateSettings).toEqual([{ voiceRate: 0.75 }]))

    await user.click(within(nav).getByRole('button', { name: 'Today' }))
    await user.click(await screen.findByRole('button', { name: 'Play pronunciation' }))
    await waitFor(() => expect(api.calls.speak).toHaveLength(2))
  })

  test('choosing another voice in Settings drops the kept clips', async () => {
    let settings: VoiceSettingsDTO | null = null
    const api = createFakeApi({
      getVoiceStatus: async () => VOICE,
      speak: async () => ({ url: CLIP }),
      getVoiceSettings: async () => (settings ??= { ...(await createFakeApi().getVoiceSettings()), tts: 'mac', googleKeySet: true, googleVoice: 'tr-TR-Wavenet-A' }),
      setVoiceSettings: async (i) => (settings = { ...(settings as VoiceSettingsDTO), ...i }),
    })
    const { user } = renderApp({ api, screens: { today: () => <AudioButton text="çay" /> } })
    await user.click(await screen.findByRole('button', { name: 'Play pronunciation' }))
    await waitFor(() => expect(api.calls.speak).toHaveLength(1))

    const nav = await screen.findByRole('navigation')
    await user.click(within(nav).getByRole('button', { name: 'Settings' }))
    await user.click(await within(screen.getByRole('main')).findByRole('button', { name: 'Voice' }))
    await user.click(await screen.findByRole('radio', { name: 'Google' }))
    await waitFor(() => expect(api.calls.setVoiceSettings).toEqual([{ tts: 'google' }]))

    await user.click(within(nav).getByRole('button', { name: 'Today' }))
    await user.click(await screen.findByRole('button', { name: 'Play pronunciation' }))
    await waitFor(() => expect(api.calls.speak).toHaveLength(2))
  })
})
