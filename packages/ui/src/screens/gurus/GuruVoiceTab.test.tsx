import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { GoogleVoiceDTO, GuruDTO, AllemniApi, VoiceSettingsDTO } from '@allemni/contract'
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createFakeApi, FAKE_AHMET, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { GuruVoiceTab } from './GuruVoiceTab'

const WAVENETS: GoogleVoiceDTO[] = [
  { id: 'tr-TR-Wavenet-A', tier: 'wavenet', variant: 'A', gender: 'female' },
  { id: 'tr-TR-Wavenet-B', tier: 'wavenet', variant: 'B', gender: 'male' },
]

const settings = (more: Partial<VoiceSettingsDTO>) => async (): Promise<VoiceSettingsDTO> => ({
  ...(await createFakeApi().getVoiceSettings()),
  ...more,
})

let client: QueryClient | null = null
function kept(): QueryClient {
  if (!client) throw new Error('the probe has not rendered')
  return client
}
function Probe({ guru }: { guru: GuruDTO }) {
  client = useQueryClient()
  return <GuruVoiceTab guru={guru} />
}

function open(guru: GuruDTO, overrides: Partial<AllemniApi> = {}, surface: 'desktop' | 'phone' = 'desktop', arabic = false) {
  const user = arabic ? { ...FAKE_USER, uiLocale: 'ar' as const } : FAKE_USER
  const api = createFakeApi({ listGoogleVoices: async () => WAVENETS, ...overrides }, { user })
  return renderApp({ api, surface, screens: { today: () => <Probe guru={guru} /> } })
}

const play = vi.fn(async () => {})
beforeEach(() => {
  vi.stubGlobal(
    'Audio',
    vi.fn(function (this: { play: typeof play; playbackRate: number }) {
      this.play = play
      this.playbackRate = 1
    }),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  play.mockClear()
  client = null
})

describe('GuruVoiceTab', () => {
  test('with a Google key, Change lists the Google voices; picking one saves it and drops the kept clips', async () => {
    const { user, api } = open(FAKE_AHMET, { getVoiceSettings: settings({ googleKeySet: true }) })
    expect(await screen.findByText('Your voice from Settings')).toBeInTheDocument()
    await waitFor(() => expect(client).not.toBeNull())
    kept().setQueryData(['speak', 'tr', 'Merhaba'], { url: 'blob:old' })

    await user.click(screen.getByRole('button', { name: 'Change' }))
    const group = within(await screen.findByRole('radiogroup', { name: 'Voice for Ahmet' }))
    expect(group.getByRole('radio', { name: 'Use my voice from Settings' })).toBeChecked()
    expect(group.getByRole('radio', { name: 'Mac voice' })).toBeInTheDocument()
    expect(await group.findByRole('radio', { name: /Wavenet A/ })).toBeInTheDocument()
    await user.click(group.getByRole('radio', { name: /Wavenet B/ }))

    await waitFor(() =>
      expect(api.calls.updateGuru).toEqual([{ id: FAKE_AHMET.id, voice: { provider: 'google', voiceName: 'tr-TR-Wavenet-B' } }]),
    )
    await waitFor(() => expect(kept().getQueryData(['speak', 'tr', 'Merhaba'])).toBeUndefined())
  })

  test('without a key the Google voices are not offered', async () => {
    const { user } = open(FAKE_AHMET)
    await user.click(await screen.findByRole('button', { name: 'Change' }))
    const group = within(await screen.findByRole('radiogroup', { name: 'Voice for Ahmet' }))
    expect(group.getAllByRole('radio')).toHaveLength(2)
    expect(group.queryByRole('radio', { name: /Wavenet/ })).not.toBeInTheDocument()
  })

  test('Preview plays the Guru’s voice, at 1× when the clip is already paced', async () => {
    const guru: GuruDTO = { ...FAKE_AHMET, voice: { provider: 'google', voiceName: 'tr-TR-Wavenet-B' } }
    const { user, api } = open(guru, {
      getVoiceSettings: settings({ googleKeySet: true }),
      previewGuruVoice: async () => ({ url: 'blob:b', paced: true }),
    })
    expect(await screen.findByText('Google · Wavenet B (male)')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Preview Wavenet B' }))
    await waitFor(() => expect(play).toHaveBeenCalled())
    expect(api.calls.previewGuruVoice).toEqual([{ voice: { provider: 'google', voiceName: 'tr-TR-Wavenet-B' }, lang: 'tr' }])
  })

  test('when the Settings voice stood in, the preview says so without blaming the Mac', async () => {
    const guru: GuruDTO = { ...FAKE_AHMET, voice: { provider: 'google', voiceName: 'tr-TR-Wavenet-B' } }
    const { user } = open(guru, {
      getVoiceSettings: settings({ googleKeySet: true }),
      previewGuruVoice: async () => ({ url: 'blob:s', fellBack: 'failed', fellBackFrom: 'google' }),
    })
    await user.click(await screen.findByRole('button', { name: 'Preview Wavenet B' }))
    expect(await screen.findByText('Google couldn’t make this clip, so your Settings voice played instead.')).toBeInTheDocument()
    expect(screen.queryByText(/Mac voice:/)).not.toBeInTheDocument()
  })

  test('a voice that cannot play says why', async () => {
    open({ ...FAKE_AHMET, voice: { provider: 'google', voiceName: 'tr-TR-Wavenet-B' } })
    expect(await screen.findByText('Uses your Settings voice until a Google key is saved.')).toBeInTheDocument()
  })

  test('a voice for another language says Turkish clips use the Settings voice', async () => {
    open({ ...FAKE_AHMET, voice: { provider: 'google', voiceName: 'ar-XA-Wavenet-A' } }, { getVoiceSettings: settings({ googleKeySet: true }) })
    expect(await screen.findByText('This voice is for another language; Turkish clips use your Settings voice.')).toBeInTheDocument()
  })

  test('the phone shows the voice read-only', async () => {
    open(FAKE_AHMET, {}, 'phone')
    expect(await screen.findByText('Your voice from Settings')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change' })).not.toBeInTheDocument()
    expect(screen.getByText('Change this in Allemni on your Mac.')).toBeInTheDocument()
  })

  test('Arabic: every line is translated', async () => {
    const { user } = open(FAKE_AHMET, {}, 'desktop', true)
    expect(await screen.findByText('صوتك من الإعدادات')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'تغيير' }))
    expect(await screen.findByRole('radiogroup', { name: 'صوت Ahmet' })).toBeInTheDocument()
  })
})
