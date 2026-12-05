import { act, screen, within } from '@testing-library/react'
import { ApiError, type AppEvent, type SttStatus, type AllemniApi, type SettingsInput, type GoogleVoiceDTO, type VoiceSettingsDTO, type VoiceStatusDTO } from '@allemni/contract'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'

const READY: VoiceStatusDTO = { tts: { lang: 'tr', voice: 'Yelda', provider: 'mac' }, stt: 'ready', sttReady: true, download: null, autoplay: true, rate: 1 }
const MAC_ONLY: VoiceSettingsDTO = {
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
const VOICES = [
  { id: 'ayse', name: 'Ayşe', accent: 'istanbul', previewUrl: null },
  { id: 'mehmet', name: 'Mehmet', accent: null, previewUrl: null },
]
const GOOD_KEY = 'sk_good_0123'
const GOOGLE_VOICES: GoogleVoiceDTO[] = [
  { id: 'tr-TR-Wavenet-A', tier: 'wavenet', variant: 'A', gender: 'female' },
  { id: 'tr-TR-Wavenet-B', tier: 'wavenet', variant: 'B', gender: 'male' },
]
const GOOGLE_KEY = 'AIza-test-good'
const GOOGLE_ON: Partial<VoiceSettingsDTO> = { tts: 'google', googleKeySet: true, googleVoice: 'tr-TR-Wavenet-A' }

// A fake main process: settings saved through updateSettings show up in the next voice status.
function openVoice(status: Partial<VoiceStatusDTO> = {}, overrides: Partial<AllemniApi> = {}, provider: Partial<VoiceSettingsDTO> = {}) {
  let voice: VoiceStatusDTO = { ...READY, ...status }
  let settings: VoiceSettingsDTO = { ...MAC_ONLY, macVoice: voice.tts.voice, ...provider }
  const listeners = new Set<(event: AppEvent) => void>()
  const fake = createFakeApi({
    getVoiceStatus: async () => voice,
    updateSettings: async (i: SettingsInput) => {
      voice = { ...voice, autoplay: i.voiceAutoplay ?? voice.autoplay, rate: i.voiceRate ?? voice.rate }
      return FAKE_USER
    },
    downloadSttModel: async () => (voice = { ...voice, stt: 'downloading', download: { done: 0, total: 190_000_000 } }),
    cancelSttDownload: async () => (voice = { ...voice, stt: 'model_missing', download: null }),
    getVoiceSettings: async () => settings,
    setVoiceSettings: async (i) => (settings = { ...settings, ...i }),
    saveElevenLabsKey: async ({ key }) => {
      if (key !== GOOD_KEY) throw new ApiError('invalid_input', 'bad_key', ['key: bad_key'])
      settings = { ...settings, tts: 'elevenlabs', ttsVoiceId: 'ayse', keySaved: true, usage: { used: 12_400, limit: 30_000 } }
      return settings
    },
    clearElevenLabsKey: async () => (settings = { ...settings, tts: 'mac', ttsVoiceId: null, keySaved: false, usage: null }),
    listElevenLabsVoices: async () => VOICES,
    saveGoogleKey: async ({ key }) => {
      if (key.startsWith('bad')) throw new ApiError('invalid_input', 'bad_key', ['key: bad_key'])
      if (key.startsWith('off')) throw new ApiError('not_ready', 'offline', ['key: offline'])
      if (key.startsWith('disabled')) throw new ApiError('invalid_input', 'api_disabled', ['key: api_disabled'])
      settings = { ...settings, tts: 'google', googleKeySet: true, googleVoice: settings.googleVoice ?? 'tr-TR-Wavenet-A' }
      return settings
    },
    clearGoogleKey: async () =>
      (settings = { ...settings, tts: settings.tts === 'google' ? 'mac' : settings.tts, googleKeySet: false, googleVoice: null }),
    listGoogleVoices: async () => GOOGLE_VOICES,
    ...overrides,
  })
  const api = Object.assign(fake, {
    onEvent(listener: (event: AppEvent) => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  })
    const emit = (event: AppEvent) =>
    act(async () => {
      listeners.forEach((l) => l(event))
    })
  const set = (next: Partial<VoiceStatusDTO>) => (voice = { ...voice, ...next })
  const rendered = renderApp({ api })
  return {
    ...rendered,
    emit,
    set,
    async region() {
      const nav = await screen.findByRole('navigation')
      await rendered.user.click(within(nav).getByRole('button', { name: 'Settings' }))
      await rendered.user.click(await within(screen.getByRole('main')).findByRole('button', { name: 'Voice' }))
      const region = within(await screen.findByRole('region', { name: 'Voice' }))
      await region.findByRole('heading', { name: 'Speech input' })
      return region
    },
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Voice settings', () => {
  test('shows the pronunciation voice by name', async () => {
    const region = await openVoice().region()
    expect(region.getByText('Yelda')).toBeInTheDocument()
    expect(region.queryByText(/No voice installed/)).toBeNull()
  })

  test('without a Turkish voice it says so, lists the steps to install one, and hides playback controls', async () => {
    const region = await openVoice({ tts: { lang: 'tr', voice: null, provider: 'mac' } }).region()
    expect(region.getByText('No voice installed for Turkish')).toBeInTheDocument()
    const steps = region.getByRole('list', { name: 'Install a voice' })
    expect(within(steps).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Open System Settings, then Accessibility, then Spoken Content.',
      'Next to System voice, choose Manage Voices.',
      'Find Turkish, download a voice, then quit and reopen Allemni.',
    ])
    expect(region.queryByRole('button', { name: 'Play sample' })).toBeNull()
    expect(region.queryByRole('switch', { name: 'Play pronunciation automatically' })).toBeNull()
  })

  test('the autoplay switch saves voiceAutoplay', async () => {
    const { region: open, api, user } = openVoice()
    const region = await open()
    const autoplay = region.getByRole('switch', { name: 'Play pronunciation automatically' })
    expect(autoplay).toBeChecked()

    await user.click(autoplay)
    expect(api.calls.updateSettings).toEqual([{ voiceAutoplay: false }])
    expect(autoplay).not.toBeChecked()
    expect(await region.findByText('Saved')).toHaveAttribute('role', 'status')
  })

  test('a failed autoplay save puts the switch back and says so', async () => {
    const { region: open, user } = openVoice({}, { updateSettings: () => Promise.reject(new Error('down')) })
    const region = await open()
    const autoplay = region.getByRole('switch', { name: 'Play pronunciation automatically' })

    await user.click(autoplay)
    expect(await region.findByText('Couldn’t save this change. Try again.')).toBeInTheDocument()
    expect(autoplay).toBeChecked()
  })

  test('speed Slower saves voiceRate 0.75', async () => {
    const { region: open, api, user } = openVoice()
    const region = await open()
    const speed = region.getByRole('radiogroup', { name: 'Speech speed' })
    expect(within(speed).getByRole('radio', { name: 'Normal' })).toBeChecked()

    await user.click(within(speed).getByRole('radio', { name: 'Slower' }))
    expect(api.calls.updateSettings).toEqual([{ voiceRate: 0.75 }])
    expect(within(speed).getByRole('radio', { name: 'Slower' })).toBeChecked()
  })

  test('Play sample speaks the Turkish sample at the chosen speed', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    const { region: open, api, user } = openVoice(
      { rate: 0.75 },
      { speak: async () => ({ url: 'allemni-audio://clip/sample.m4a' }) },
    )
    const region = await open()
    expect(region.getByText('Merhaba, nasılsın?')).toHaveAttribute('lang', 'tr')

    await user.click(region.getByRole('button', { name: 'Play sample' }))
    expect(api.calls.speak).toEqual([{ text: 'Merhaba, nasılsın?', lang: 'tr' }])
    expect(play).toHaveBeenCalledTimes(1)
    expect((play.mock.contexts[0] as HTMLAudioElement).playbackRate).toBe(0.75)
  })

  test.each<[SttStatus, string]>([
    ['ready', 'Ready. Use the microphone button in lessons to answer out loud.'],
    ['not_installed', 'Speech input needs whisper.cpp. Install it in Terminal with this command, then check again.'],
    ['model_missing', 'Speech input needs a speech model on this Mac.'],
    ['downloading', 'Downloading the speech model'],
  ])('speech input status %s renders its text', async (stt, text) => {
    const download = stt === 'downloading' ? { done: 0, total: 190_000_000 } : null
    const region = await openVoice({ stt, download }).region()
    expect(region.getByText(text)).toBeInTheDocument()
  })

  test('not installed shows the brew command with a copy button', async () => {
    const { region: open, user, api, set } = openVoice({ stt: 'not_installed' })
    const region = await open()
    const command = region.getByText('brew install whisper-cpp')
    expect(command.closest('[dir]')).toHaveAttribute('dir', 'ltr')

    await user.click(region.getByRole('button', { name: 'Copy command' }))
    expect(await navigator.clipboard.readText()).toBe('brew install whisper-cpp')
    expect(await region.findByText('Copied')).toHaveAttribute('role', 'status')

    set({ stt: 'model_missing' })
    await user.click(region.getByRole('button', { name: 'Check again' }))
    expect(await region.findByText('Speech input needs a speech model on this Mac.')).toBeInTheDocument()
    expect(api.calls.getVoiceStatus.length).toBeGreaterThan(1)
  })

  test('download calls downloadSttModel, the progress bar follows events, and Cancel stops it', async () => {
    const { region: open, user, api, emit, set } = openVoice({ stt: 'model_missing' })
    const region = await open()

    await user.click(region.getByRole('button', { name: 'Download speech model (about 190 MB)' }))
    expect(api.calls.downloadSttModel).toHaveLength(1)
    const bar = (await region.findByRole('progressbar', { name: 'Downloading the speech model' })) as HTMLProgressElement
    expect(bar.value).toBe(0)

    await emit({ type: 'stt.download', done: 95_000_000, total: 190_000_000, status: 'running' })
    expect(await region.findByText('95 MB of 190 MB')).toBeInTheDocument()
    expect(bar.value).toBe(95_000_000)
    expect(bar.max).toBe(190_000_000)

    await user.click(region.getByRole('button', { name: 'Cancel download' }))
    expect(api.calls.cancelSttDownload).toHaveLength(1)
    expect(await region.findByRole('button', { name: 'Download speech model (about 190 MB)' })).toBeInTheDocument()

    await user.click(region.getByRole('button', { name: 'Download speech model (about 190 MB)' }))
    set({ stt: 'ready', download: null })
    await emit({ type: 'stt.download', done: 190_000_000, total: 190_000_000, status: 'ok' })
    expect(await region.findByText('Ready. Use the microphone button in lessons to answer out loud.')).toBeInTheDocument()
  })

  test('a failed download says how to retry and offers the button again', async () => {
    const { region: open, user, emit, set } = openVoice({ stt: 'model_missing' })
    const region = await open()
    await user.click(region.getByRole('button', { name: 'Download speech model (about 190 MB)' }))
    await region.findByRole('progressbar')

    set({ stt: 'model_missing', download: null })
    await emit({ type: 'stt.download', done: 10, total: 190_000_000, status: 'failed' })
    expect(await region.findByText('The download didn’t finish. Check your internet connection and try again.')).toHaveAttribute(
      'role',
      'alert',
    )
    expect(await region.findByRole('button', { name: 'Download speech model (about 190 MB)' })).toBeInTheDocument()
  })

  test('renders in Arabic with the command kept left-to-right', async () => {
    const api = createFakeApi(
      { getVoiceStatus: async () => ({ ...READY, stt: 'not_installed' }) },
      { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } },
    )
    const { user } = renderApp({ api })
    const nav = await screen.findByRole('navigation')
    await user.click(within(nav).getByRole('button', { name: 'الإعدادات' }))
    await user.click(await within(screen.getByRole('main')).findByRole('button', { name: 'الصوت' }))
    const region = within(await screen.findByRole('region', { name: 'الصوت' }))
    expect(await region.findByRole('heading', { name: 'الإدخال الصوتي' })).toBeInTheDocument()
    expect(region.getByText('brew install whisper-cpp').closest('[dir]')).toHaveAttribute('dir', 'ltr')
    // Without its own direction the sample renders as "?Merhaba, nasılsın" inside the RTL page.
    expect(region.getByText('Merhaba, nasılsın?')).toHaveAttribute('dir', 'auto')
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
  })
})

describe('Voice provider', () => {
  test('the Mac tab names the voice and says how to get the enhanced one', async () => {
    const region = await openVoice().region()
    const providers = region.getByRole('radiogroup', { name: 'Voice provider' })
    expect(within(providers).getByRole('radio', { name: 'Mac voice' })).toBeChecked()
    expect(region.getByText('Yelda')).toBeInTheDocument()
    expect(
      region.getByText(
        'For a better free voice: System Settings → Accessibility → Spoken Content → System voice → Manage Voices → Turkish → Yelda (Enhanced)',
      ),
    ).toBeInTheDocument()
  })

  test('an enhanced Mac voice needs no hint', async () => {
    const region = await openVoice({ tts: { lang: 'tr', voice: 'Yelda (Enhanced)', provider: 'mac' } }, {}, { macEnhanced: true }).region()
    expect(region.getByText('Yelda (Enhanced)')).toBeInTheDocument()
    expect(region.queryByText(/For a better free voice/)).toBeNull()
  })

  test('saving a key switches to ElevenLabs and shows the usage', async () => {
    const { region: open, user, api } = openVoice()
    const region = await open()
    await user.click(region.getByRole('radio', { name: 'ElevenLabs' }))
    expect(region.getByRole('link', { name: 'Get an API key' })).toHaveAttribute('href', 'https://elevenlabs.io/app/settings/api-keys')
    const field = region.getByLabelText('ElevenLabs API key')
    expect(field).toHaveAttribute('type', 'password')

    await user.type(field, GOOD_KEY)
    await user.click(region.getByRole('button', { name: 'Save key' }))
    expect(api.calls.saveElevenLabsKey).toEqual([{ key: GOOD_KEY }])
    expect(await region.findByText('12,400 of 30,000 characters this month')).toBeInTheDocument()
    expect(region.getByText('Key saved')).toBeInTheDocument()
    expect(region.queryByLabelText('ElevenLabs API key')).toBeNull()
    expect(within(region.getByRole('radiogroup', { name: 'Voice' })).getByRole('radio', { name: /Ayşe/ })).toBeChecked()
  })

  test('a key ElevenLabs does not accept says so and keeps the field', async () => {
    const { region: open, user } = openVoice()
    const region = await open()
    await user.click(region.getByRole('radio', { name: 'ElevenLabs' }))
    await user.type(region.getByLabelText('ElevenLabs API key'), 'sk_wrong')
    await user.click(region.getByRole('button', { name: 'Save key' }))
    expect(await region.findByText('Key not accepted. Check it and try again.')).toBeInTheDocument()
    expect(region.getByLabelText('ElevenLabs API key')).toHaveAttribute('aria-invalid', 'true')
  })

  test('a saved key ElevenLabs stopped accepting says "Key not accepted"', async () => {
    const { region: open } = openVoice({}, {}, { tts: 'elevenlabs', ttsVoiceId: 'ayse', keySaved: true, keyRejected: true })
    const region = await open()
    expect(await region.findByText('Key not accepted. Remove it and save a new one.')).toBeInTheDocument()
    expect(region.queryByText(/characters this month/)).toBeNull()
  })

  test('picking a voice saves it, and Preview plays it', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    const { region: open, user, api } = openVoice(
      {},
      { previewVoice: async () => ({ url: 'allemni-audio://clip/preview.m4a' }) },
      { tts: 'elevenlabs', ttsVoiceId: 'ayse', keySaved: true, usage: { used: 0, limit: 10_000 } },
    )
    const region = await open()
    const voices = within(await region.findByRole('radiogroup', { name: 'Voice' }))
    await user.click(voices.getByRole('radio', { name: /Mehmet/ }))
    expect(api.calls.setVoiceSettings).toEqual([{ ttsVoiceId: 'mehmet' }])

    await user.click(region.getByRole('button', { name: 'Preview Mehmet' }))
    expect(api.calls.previewVoice).toEqual([{ voiceId: 'mehmet' }])
    expect(play).toHaveBeenCalledTimes(1)
  })

  test('the Mac tab switches a learner on ElevenLabs back to the Mac voice', async () => {
    const { region: open, user, api } = openVoice({}, {}, { tts: 'elevenlabs', ttsVoiceId: 'ayse', keySaved: true })
    const region = await open()
    await user.click(region.getByRole('radio', { name: 'Mac voice' }))
    expect(api.calls.setVoiceSettings).toEqual([{ tts: 'mac' }])
  })

  test('Remove asks first; Cancel keeps the key', async () => {
    const { region: open, user, api } = openVoice({}, {}, { tts: 'elevenlabs', ttsVoiceId: 'ayse', keySaved: true })
    const region = await open()
    await user.click(region.getByRole('button', { name: 'Remove key' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Remove the ElevenLabs key?' }))
    await user.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(api.calls.clearElevenLabsKey).toHaveLength(0)
    expect(screen.queryByRole('dialog')).toBeNull()

    await user.click(region.getByRole('button', { name: 'Remove key' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove key' }))
    expect(api.calls.clearElevenLabsKey).toHaveLength(1)
    expect(await region.findByLabelText('ElevenLabs API key')).toBeInTheDocument()
  })

  test('the provider choice renders in Arabic with the key field left-to-right', async () => {
    const api = createFakeApi(
      { getVoiceStatus: async () => READY, getVoiceSettings: async () => ({ ...MAC_ONLY, tts: 'elevenlabs' as const }) },
      { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } },
    )
    const { user } = renderApp({ api })
    const nav = await screen.findByRole('navigation')
    await user.click(within(nav).getByRole('button', { name: 'الإعدادات' }))
    await user.click(await within(screen.getByRole('main')).findByRole('button', { name: 'الصوت' }))
    const region = within(await screen.findByRole('region', { name: 'الصوت' }))
    const providers = await region.findByRole('radiogroup', { name: 'مزوّد الصوت' })
    expect(within(providers).getByRole('radio', { name: 'ElevenLabs' })).toBeChecked()
    expect(region.getByLabelText('مفتاح API من ElevenLabs')).toHaveAttribute('dir', 'ltr')
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
  })
})

describe('Google voice', () => {
  test('offers three providers; Google without a key opens the key form and saves nothing', async () => {
    const { region: open, user, api } = openVoice()
    const region = await open()
    const providers = region.getByRole('radiogroup', { name: 'Voice provider' })
    expect(within(providers).getAllByRole('radio')).toHaveLength(3)

    await user.click(within(providers).getByRole('radio', { name: 'Google' }))
    expect(within(providers).getByRole('radio', { name: 'Google' })).toBeChecked()
    expect(region.getByText(/Natural Turkish voices from Google Cloud/)).toBeInTheDocument()
    const field = region.getByLabelText('Google Cloud API key')
    expect(field).toHaveAttribute('type', 'password')
    expect(field).toHaveAttribute('dir', 'ltr')
    expect(field).toHaveAccessibleDescription(/turn on the Text-to-Speech API and billing/)
    expect(region.getByRole('link', { name: 'Get an API key' })).toHaveAttribute('href', 'https://console.cloud.google.com/apis/credentials')
    expect(api.calls.setVoiceSettings).toEqual([])
  })

  test('saving a key shows "Key saved", the quota note and the voice list with the first voice chosen', async () => {
    const { region: open, user, api } = openVoice()
    const region = await open()
    await user.click(region.getByRole('radio', { name: 'Google' }))
    await user.type(region.getByLabelText('Google Cloud API key'), GOOGLE_KEY)
    await user.click(region.getByRole('button', { name: 'Save key' }))

    expect(api.calls.saveGoogleKey).toEqual([{ key: GOOGLE_KEY }])
    expect(await region.findByText('Key saved')).toBeInTheDocument()
    expect(region.queryByLabelText('Google Cloud API key')).toBeNull()
    const voices = within(await region.findByRole('radiogroup', { name: 'Voice' }))
    expect(voices.getByRole('radio', { name: 'Wavenet A (female)' })).toBeChecked()
    expect(voices.getByRole('radio', { name: 'Wavenet B (male)' })).not.toBeChecked()
    expect(region.getByText(/Google bills by character/)).toBeInTheDocument()
    expect(region.getByRole('link', { name: 'Google Cloud Console' })).toHaveAttribute(
      'href',
      'https://console.cloud.google.com/apis/api/texttospeech.googleapis.com/quotas',
    )
  })

  test.each([
    ['bad-key', 'Key not accepted. Check it and try again.'],
    ['disabled-key', 'This key’s project doesn’t have the Text-to-Speech API turned on.'],
    ['offline-key', 'Couldn’t reach Google. Check your internet connection and try again.'],
  ])('a refused key (%s) says why and keeps the field', async (key, copy) => {
    const { region: open, user } = openVoice()
    const region = await open()
    await user.click(region.getByRole('radio', { name: 'Google' }))
    await user.type(region.getByLabelText('Google Cloud API key'), key)
    await user.click(region.getByRole('button', { name: 'Save key' }))
    expect(await region.findByText(copy)).toBeInTheDocument()
    expect(region.getByLabelText('Google Cloud API key')).toHaveValue(key)
    expect(region.queryByText('Key saved')).toBeNull()
  })

  test('picking a voice saves it, and Preview plays it at 1× when the speed is already in the clip', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    const { region: open, user, api } = openVoice(
      { rate: 0.75, tts: { lang: 'tr', voice: 'tr-TR-Wavenet-A', provider: 'google' } },
      { previewGoogleVoice: async () => ({ url: 'allemni-audio://clip/g.m4a', paced: true }) },
      GOOGLE_ON,
    )
    const region = await open()
    const voices = within(await region.findByRole('radiogroup', { name: 'Voice' }))
    await user.click(voices.getByRole('radio', { name: 'Wavenet B (male)' }))
    expect(api.calls.setVoiceSettings).toEqual([{ googleVoice: 'tr-TR-Wavenet-B' }])
    expect(voices.getByRole('radio', { name: 'Wavenet B (male)' })).toBeChecked()

    await user.click(region.getByRole('button', { name: 'Preview Wavenet B' }))
    expect(api.calls.previewGoogleVoice).toEqual([{ voiceName: 'tr-TR-Wavenet-B' }])
    expect(play).toHaveBeenCalledTimes(1)
    expect((play.mock.contexts[0] as HTMLAudioElement).playbackRate).toBe(1)
  })

  test('a preview that fell back to the Mac voice says why instead of playing', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    const { region: open, user } = openVoice(
      {},
      { previewGoogleVoice: async () => ({ url: 'allemni-audio://clip/m.m4a', fellBack: 'quota', fellBackFrom: 'google' }) },
      GOOGLE_ON,
    )
    const region = await open()
    await user.click(await region.findByRole('button', { name: 'Preview Wavenet A' }))
    expect(await region.findByText('Using the Mac voice: Google quota or billing limit reached')).toHaveAttribute('role', 'alert')
    expect(play).not.toHaveBeenCalled()
  })

  test('no voices says so', async () => {
    const region = await openVoice({}, { listGoogleVoices: async () => [] }, GOOGLE_ON).region()
    expect(await region.findByText('No Turkish voices found. Check your connection, then open this page again.')).toBeInTheDocument()
  })

  test('Remove asks first, then clears the key', async () => {
    const { region: open, user, api } = openVoice({}, {}, GOOGLE_ON)
    const region = await open()
    await user.click(region.getByRole('button', { name: 'Remove key' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Remove the Google Cloud key?' }))
    expect(dialog.getByText(/Clips already made stay on this Mac/)).toBeInTheDocument()
    await user.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(api.calls.clearGoogleKey).toHaveLength(0)

    await user.click(region.getByRole('button', { name: 'Remove key' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove key' }))
    expect(api.calls.clearGoogleKey).toHaveLength(1)
    expect(await region.findByLabelText('Google Cloud API key')).toBeInTheDocument()
  })

  test('a saved key Google stopped accepting says "Key not accepted"', async () => {
    const region = await openVoice({}, {}, { ...GOOGLE_ON, googleKeyRejected: true }).region()
    expect(await region.findByText('Key not accepted. Remove it and save a new one.')).toHaveAttribute('role', 'alert')
  })

  test('with a key saved, the tabs switch between Mac and Google; ElevenLabs without a key saves nothing', async () => {
    const { region: open, user, api } = openVoice({}, {}, { ...GOOGLE_ON, tts: 'mac' })
    const region = await open()
    await user.click(region.getByRole('radio', { name: 'Google' }))
    expect(api.calls.setVoiceSettings).toEqual([{ tts: 'google' }])
    await user.click(region.getByRole('radio', { name: 'ElevenLabs' }))
    expect(api.calls.setVoiceSettings).toEqual([{ tts: 'google' }])
    await user.click(region.getByRole('radio', { name: 'Mac voice' }))
    expect(api.calls.setVoiceSettings).toEqual([{ tts: 'google' }, { tts: 'mac' }])
  })

  test('the speed says Google clips are made at it, and the sample plays a paced clip at 1×', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    const { region: open, user } = openVoice(
      { rate: 0.75, tts: { lang: 'tr', voice: 'tr-TR-Wavenet-A', provider: 'google' } },
      { speak: async () => ({ url: 'allemni-audio://clip/s.m4a', paced: true }) },
      GOOGLE_ON,
    )
    const region = await open()
    expect(region.getByText('Google voices are made at this speed; changing it makes new clips.')).toBeInTheDocument()
    await user.click(region.getByRole('button', { name: 'Play sample' }))
    expect((play.mock.contexts[0] as HTMLAudioElement).playbackRate).toBe(1)
  })

  test('the speed hint is only for Google', async () => {
    const region = await openVoice().region()
    expect(region.queryByText(/Google voices are made at this speed/)).toBeNull()
  })

  test('renders in Arabic, right-to-left, with voice names kept left-to-right', async () => {
    const api = createFakeApi(
      {
        getVoiceStatus: async () => ({ ...READY, tts: { lang: 'tr', voice: 'tr-TR-Wavenet-A', provider: 'google' as const } }),
        getVoiceSettings: async () => ({ ...MAC_ONLY, ...GOOGLE_ON }),
        listGoogleVoices: async () => GOOGLE_VOICES,
      },
      { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } },
    )
    const { user } = renderApp({ api })
    const nav = await screen.findByRole('navigation')
    await user.click(within(nav).getByRole('button', { name: 'الإعدادات' }))
    await user.click(await within(screen.getByRole('main')).findByRole('button', { name: 'الصوت' }))
    const region = within(await screen.findByRole('region', { name: 'الصوت' }))
    const providers = await region.findByRole('radiogroup', { name: 'مزوّد الصوت' })
    expect(within(providers).getByRole('radio', { name: 'Google' })).toBeChecked()
    expect(region.getByText('تم حفظ المفتاح')).toBeInTheDocument()
    expect(region.getByText('تُصنع أصوات Google بهذه السرعة، وتغييرها يصنع مقاطع جديدة.')).toBeInTheDocument()
    const voices = within(await region.findByRole('radiogroup', { name: 'الصوت' }))
    const radio = voices.getByRole('radio', { name: 'Wavenet A (أنثى)' })
    expect(radio).toBeChecked()
    const name = voices.getByText('Wavenet A')
    expect(name.tagName).toBe('BDI')
    expect(name).toHaveAttribute('dir', 'ltr')
    expect(region.getByRole('button', { name: 'استماع إلى Wavenet B' })).toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
  })

  test('the key form renders in Arabic', async () => {
    const api = createFakeApi(
      { getVoiceStatus: async () => READY, getVoiceSettings: async () => MAC_ONLY },
      { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } },
    )
    const { user } = renderApp({ api })
    const nav = await screen.findByRole('navigation')
    await user.click(within(nav).getByRole('button', { name: 'الإعدادات' }))
    await user.click(await within(screen.getByRole('main')).findByRole('button', { name: 'الصوت' }))
    const region = within(await screen.findByRole('region', { name: 'الصوت' }))
    await user.click(await region.findByRole('radio', { name: 'Google' }))
    expect(region.getByLabelText('مفتاح API من Google Cloud')).toHaveAttribute('dir', 'ltr')
    expect(region.getByRole('button', { name: 'حفظ المفتاح' })).toBeInTheDocument()
  })
})

describe('Voice on the phone', () => {
  test.each([
    ['google', 'tr-TR-Wavenet-B', 'Google voice'],
    ['elevenlabs', 'Yelda', 'ElevenLabs voice'],
  ] as const)('with %s on the Mac it names the provider and offers no key field', async (provider, voice, label) => {
    const api = createFakeApi({ getVoiceStatus: async () => ({ ...READY, tts: { lang: 'tr', voice, provider } }) })
    const { user } = renderApp({ api, surface: 'phone' })
    const nav = await screen.findByRole('navigation')
    await user.click(within(nav).getByRole('button', { name: 'Settings' }))
    await user.click(await within(screen.getByRole('main')).findByRole('button', { name: 'Voice' }))
    const region = within(await screen.findByRole('region', { name: 'Voice' }))
    expect(await region.findByText(label)).toBeInTheDocument()
    expect(region.getAllByText('Set this up in Allemni on your Mac.').length).toBeGreaterThan(0)
    expect(region.queryByLabelText('Google Cloud API key')).toBeNull()
    expect(region.queryByRole('radiogroup', { name: 'Voice provider' })).toBeNull()
  })
})

describe('Speech input provider', () => {
  test('offers whisper on this Mac or ElevenLabs Scribe; Scribe without a key asks for one and saves nothing', async () => {
    const { region: open, user, api } = openVoice({ stt: 'not_installed', sttReady: false })
    const region = await open()
    const choice = await region.findByRole('radiogroup', { name: 'Speech input provider' })
    expect(within(choice).getByRole('radio', { name: 'On this Mac (whisper)' })).toBeChecked()
    expect(region.getByText('brew install whisper-cpp')).toBeInTheDocument()

    await user.click(within(choice).getByRole('radio', { name: 'ElevenLabs Scribe' }))
    expect(await region.findByText(/Scribe needs an ElevenLabs API key/)).toBeInTheDocument()
    expect(region.queryByText('brew install whisper-cpp')).not.toBeInTheDocument()
    expect(api.calls.setVoiceSettings).toEqual([])
  })

  test('with a key saved, choosing Scribe saves it, and whisper can be chosen again', async () => {
    const { region: open, user, api } = openVoice({ stt: 'not_installed', sttReady: true }, {}, { keySaved: true, usage: { used: 1, limit: 10 } })
    const region = await open()
    expect(await region.findByText('Until whisper is set up, ElevenLabs Scribe turns your speech into text.')).toBeInTheDocument()
    const choice = await region.findByRole('radiogroup', { name: 'Speech input provider' })

    await user.click(within(choice).getByRole('radio', { name: 'ElevenLabs Scribe' }))
    expect(await region.findByText(/Scribe sends what you say to ElevenLabs/)).toBeInTheDocument()
    expect(api.calls.setVoiceSettings).toEqual([{ stt: 'elevenlabs' }])

    await user.click(within(choice).getByRole('radio', { name: 'On this Mac (whisper)' }))
    expect(await region.findByText('brew install whisper-cpp')).toBeInTheDocument()
    expect(api.calls.setVoiceSettings).toEqual([{ stt: 'elevenlabs' }, { stt: 'whisper' }])
  })

  test('the speech input choice renders in Arabic', async () => {
    const api = createFakeApi(
      { getVoiceStatus: async () => ({ ...READY, stt: 'not_installed', sttReady: true }), getVoiceSettings: async () => ({ ...MAC_ONLY, keySaved: true, stt: 'elevenlabs' as const }) },
      { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } },
    )
    const { user } = renderApp({ api })
    const nav = await screen.findByRole('navigation')
    await user.click(within(nav).getByRole('button', { name: 'الإعدادات' }))
    await user.click(await within(screen.getByRole('main')).findByRole('button', { name: 'الصوت' }))
    const region = within(await screen.findByRole('region', { name: 'الصوت' }))
    const choice = await region.findByRole('radiogroup', { name: 'مزوّد الإدخال الصوتي' })
    expect(within(choice).getByRole('radio', { name: 'ElevenLabs Scribe' })).toBeChecked()
  })
})

describe('Hands-free speaking', () => {
  test('with speech input ready, the three settings show with help text and save', async () => {
    const { region: open, api, user } = openVoice()
    const region = await open()
    const handsFree = await region.findByRole('switch', { name: 'Hands-free speaking' })
    expect(handsFree).toBeChecked()
    expect(handsFree).toHaveAccessibleDescription(/mic opens by itself/)
    expect(region.getByRole('switch', { name: 'Play Guru replies aloud' })).toHaveAccessibleDescription(/reply has played/)
    const pause = region.getByRole('radiogroup', { name: 'Pause between turns' })
    expect(within(pause).getByRole('radio', { name: 'Normal' })).toBeChecked()
    expect(region.getByText(/Choose Long if you stop to think/)).toBeInTheDocument()

    await user.click(within(pause).getByRole('radio', { name: 'Long' }))
    expect(api.calls.setVoiceSettings).toEqual([{ endSilenceMs: 1500 }])
    expect(within(pause).getByRole('radio', { name: 'Long' })).toBeChecked()

    await user.click(region.getByRole('switch', { name: 'Play Guru replies aloud' }))
    expect(api.calls.setVoiceSettings).toEqual([{ endSilenceMs: 1500 }, { speakReplies: false }])
  })

  test('turning hands-free off saves it and hides the settings that only apply to it', async () => {
    const { region: open, api, user } = openVoice()
    const region = await open()
    await user.click(await region.findByRole('switch', { name: 'Hands-free speaking' }))
    expect(api.calls.setVoiceSettings).toEqual([{ handsFree: false }])
    expect(region.getByRole('switch', { name: 'Hands-free speaking' })).not.toBeChecked()
    expect(region.queryByRole('switch', { name: 'Play Guru replies aloud' })).toBeNull()
    expect(region.queryByRole('radiogroup', { name: 'Pause between turns' })).toBeNull()
  })

  test('a failed save puts the setting back and says so', async () => {
    const { region: open, user } = openVoice({}, { setVoiceSettings: () => Promise.reject(new Error('down')) })
    const region = await open()
    const handsFree = await region.findByRole('switch', { name: 'Hands-free speaking' })
    await user.click(handsFree)
    expect(await region.findByText('Couldn’t save this change. Try again.')).toBeInTheDocument()
    expect(handsFree).toBeChecked()
  })

  test('without speech input the settings stay hidden behind its set-up', async () => {
    const region = await openVoice({ stt: 'not_installed', sttReady: false }).region()
    expect(region.getByText('brew install whisper-cpp')).toBeInTheDocument()
    expect(region.queryByRole('switch', { name: 'Hands-free speaking' })).toBeNull()
    expect(region.queryByRole('radiogroup', { name: 'Pause between turns' })).toBeNull()
  })

  test('renders in Arabic', async () => {
    const api = createFakeApi(
      { getVoiceStatus: async () => READY, getVoiceSettings: async () => ({ ...MAC_ONLY, endSilenceMs: 1500 as const }) },
      { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } },
    )
    const { user } = renderApp({ api })
    const nav = await screen.findByRole('navigation')
    await user.click(within(nav).getByRole('button', { name: 'الإعدادات' }))
    await user.click(await within(screen.getByRole('main')).findByRole('button', { name: 'الصوت' }))
    const region = within(await screen.findByRole('region', { name: 'الصوت' }))
    expect(await region.findByRole('switch', { name: 'التحدّث دون استخدام اليدين' })).toBeChecked()
    const pause = region.getByRole('radiogroup', { name: 'مدة التوقف بين الأدوار' })
    expect(within(pause).getByRole('radio', { name: 'طويلة' })).toBeChecked()
  })
})
