import type { SpeakDTO, VoiceStatusDTO } from '@allemni/contract'
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createFakeApi, FAKE_USER } from '../test/fakeApi'
import { renderApp } from '../test/renderApp'
import { AudioButton } from './AudioButton'

const VOICE: VoiceStatusDTO = { tts: { lang: 'tr', voice: 'ElevenLabs', provider: 'mac' }, stt: 'not_installed', sttReady: false, download: null, autoplay: false, rate: 1 }
const CLIP = 'allemni-audio://clip/' + 'b'.repeat(64) + '.m4a'

let played: string[] = []

beforeEach(() => {
  played = []
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    played.push(this.src)
    return Promise.resolve()
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

function run(speak: () => Promise<SpeakDTO>, init?: Parameters<typeof createFakeApi>[1]) {
  const api = createFakeApi({ getVoiceStatus: async () => VOICE, speak }, init)
  return renderApp({
    api,
    screens: {
      today: () => (
        <>
          <AudioButton text="çay" />
          <AudioButton text="su" />
        </>
      ),
    },
  })
}

describe('voice fallback notice', () => {
  test('a fallback clip still plays, and the notice says why once per session', async () => {
    const { user, api } = run(async () => ({ url: CLIP, fellBack: 'quota' }))
    const [first, second] = await screen.findAllByRole('button', { name: 'Play pronunciation' })
    if (!first || !second) throw new Error('no buttons')

    await user.click(first)
    await waitFor(() => expect(played).toEqual([CLIP]))
    const notice = await screen.findByText('Using the Mac voice: ElevenLabs quota reached')
    await user.click(within(notice.closest('[role="status"]') as HTMLElement).getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText('Using the Mac voice: ElevenLabs quota reached')).toBeNull()

    await user.click(second)
    await waitFor(() => expect(played).toHaveLength(2))
    expect(screen.queryByText(/Using the Mac voice/)).toBeNull()
    // A fallback clip is not kept: the next play asks ElevenLabs again.
    await user.click(first)
    await waitFor(() => expect(api.calls.speak.filter((c) => (c as { text: string }).text === 'çay')).toHaveLength(2))
  })

  test('says it in Arabic', async () => {
    const { user } = run(async () => ({ url: CLIP, fellBack: 'offline' }), { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } })
    const [first] = await screen.findAllByRole('button', { name: 'استمع إلى النطق' })
    if (!first) throw new Error('no button')
    await user.click(first)
    expect(await screen.findByText('يُستخدم صوت Mac: تعذّر الوصول إلى ElevenLabs')).toBeInTheDocument()
  })

  test('no notice for an ordinary clip', async () => {
    const { user } = run(async () => ({ url: CLIP }))
    const [first] = await screen.findAllByRole('button', { name: 'Play pronunciation' })
    if (!first) throw new Error('no button')
    await user.click(first)
    await waitFor(() => expect(played).toHaveLength(1))
    expect(screen.queryByText(/Using the Mac voice/)).toBeNull()
  })

  test('a Google fallback names Google, once', async () => {
    const { user } = run(async () => ({ url: CLIP, fellBack: 'quota', fellBackFrom: 'google' }))
    const [first, second] = await screen.findAllByRole('button', { name: 'Play pronunciation' })
    if (!first || !second) throw new Error('no buttons')
    await user.click(first)
    expect(await screen.findByText('Using the Mac voice: Google quota or billing limit reached')).toBeInTheDocument()
    expect(screen.queryByText(/ElevenLabs/)).toBeNull()
    await user.click(second)
    await waitFor(() => expect(played).toHaveLength(2))
    expect(screen.getAllByText(/Using the Mac voice/)).toHaveLength(1)
  })

  test('says the Google fallback in Arabic', async () => {
    const { user } = run(async () => ({ url: CLIP, fellBack: 'offline', fellBackFrom: 'google' }), {
      user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' },
    })
    const [first] = await screen.findAllByRole('button', { name: 'استمع إلى النطق' })
    if (!first) throw new Error('no button')
    await user.click(first)
    expect(await screen.findByText('يُستخدم صوت Mac: تعذّر الوصول إلى Google')).toBeInTheDocument()
  })
})
