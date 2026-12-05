import type { VoiceStatusDTO, WatchItemDTO } from '@allemni/contract'
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { createFakeApi } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { ClipCard } from './ClipCard'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

const ITEM: WatchItemDTO = {
  clip: { videoId: 'evde0000001', title: 'Easy Turkish 12', startMs: 3_400, endMs: 5_200, text: 'Evde kimse yok, değil mi?', auto: false },
  nodeId: 'tr.a1.vocab.ev',
  nodeTitle: { en: 'At home', ar: 'في البيت' },
  level: 'A1',
}

const READY: VoiceStatusDTO = { tts: { lang: 'tr', voice: null, provider: 'mac' }, stt: 'ready', sttReady: true, download: null, autoplay: false, rate: 1 }

function run(api = createFakeApi()) {
  return renderApp({ api, screens: { today: () => <ClipCard item={ITEM} /> } })
}

describe('ClipCard', () => {
  test('nothing loads from YouTube until Play clip is pressed', async () => {
    const { user } = run()
    const play = await screen.findByRole('button', { name: 'Play clip' })
    expect(document.querySelector('iframe')).toBeNull()
    await user.click(play)
    expect(document.querySelector('iframe')).not.toBeNull()
  })

  test('every caption word is a lookup button; pressing one opens its entry', async () => {
    const { user, api } = run()
    const caption = await screen.findByRole('group', { name: 'Caption' })
    expect(caption).toHaveAttribute('lang', 'tr')
    expect(caption).toHaveAttribute('dir', 'ltr')
    const words = within(caption).getAllByRole('button')
    // Punctuation stays in the line but is not part of the word looked up.
    expect(words.map((w) => w.textContent)).toEqual(['Evde', 'kimse', 'yok', 'değil', 'mi'])
    expect(caption).toHaveTextContent('Evde kimse yok, değil mi?')

    await user.click(within(caption).getByRole('button', { name: 'yok' }))
    expect(api.calls.lookupWord).toEqual([{ word: 'yok' }])
    expect(within(caption).getByRole('button', { name: 'yok' })).toHaveAttribute('aria-expanded', 'true')
  })

  test('shows the video title and the topic it was matched to', async () => {
    run()
    expect(await screen.findByText('Easy Turkish 12')).toBeInTheDocument()
    expect(screen.getByText('At home')).toBeInTheDocument()
    expect(screen.getByText('A1')).toBeInTheDocument()
  })

  test('Say it shows once speech input is ready', async () => {
    run(createFakeApi({ getVoiceStatus: async () => READY }))
    expect(await screen.findByRole('button', { name: 'Say it' })).toBeInTheDocument()
  })

  test('in Arabic the topic is Arabic and the caption stays left to right', async () => {
    const { user } = run()
    await screen.findByText('At home')
    await user.click(screen.getByRole('radio', { name: 'العربية' }))
    expect(await screen.findByText('في البيت')).toBeInTheDocument()
    const caption = screen.getByRole('group', { name: 'الترجمة النصية' })
    expect(caption).toHaveAttribute('dir', 'ltr')
    expect(caption).toHaveAttribute('lang', 'tr')
  })
})
