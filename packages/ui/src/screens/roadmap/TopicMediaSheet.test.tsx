import type { NodeMediaDTO } from '@allemni/contract'
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { TopicMediaSheet } from './TopicMediaSheet'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

const MEDIA: NodeMediaDTO = {
  clips: [
    { videoId: 'vidA0000001', title: 'Easy Turkish 12', startMs: 1_000, endMs: 3_000, text: 'Evde kimse yok.', auto: false, phrase: 'ev' },
    { videoId: 'vidB0000001', title: 'Easy Turkish 14', startMs: 4_000, endMs: 6_000, text: 'Evler büyük.', auto: true, phrase: 'ev' },
  ],
  sentences: [{ id: 7, text: 'Ev nerede?', translations: { en: 'Where is the house?', ar: 'أين البيت؟' }, audio: false, url: 'https://tatoeba.org/sentences/show/7' }],
}

function open(o: { media?: NodeMediaDTO; arabic?: boolean; surface?: 'desktop' | 'phone' } = {}) {
  const user = o.arabic ? { ...FAKE_USER, uiLocale: 'ar' as const, explanationLocale: 'ar' as const } : FAKE_USER
  const api = createFakeApi({ getTopicMedia: async () => o.media ?? MEDIA }, { user })
  const Screen = () => <TopicMediaSheet nodeId="tr.a1.vocab_set.city-places" title={{ en: 'City places', ar: 'أماكن المدينة' }} locale={o.arabic ? 'ar' : 'en'} lang="tr" onClose={() => {}} />
  return renderApp({ api, screens: { today: Screen }, surface: o.surface })
}

describe('TopicMediaSheet', () => {
  test('lists the topic’s clips, each mounted on Play only, and its sentences', async () => {
    open()
    const sheet = await screen.findByRole('dialog', { name: 'City places' })
    expect(within(sheet).getByText('See it in real videos')).toBeInTheDocument()
    expect(await within(sheet).findAllByRole('button', { name: 'Play clip' })).toHaveLength(2)
    expect(document.querySelector('iframe')).toBeNull()
    expect(within(sheet).getByRole('region', { name: 'More examples' })).toHaveTextContent('Ev nerede?')
  })

  test('a topic with nothing found says so', async () => {
    open({ media: { clips: [], sentences: [] } })
    const sheet = await screen.findByRole('dialog', { name: 'City places' })
    expect(await within(sheet).findByText('No clips for this topic yet.')).toBeInTheDocument()
  })

  test('in Arabic it slides in from the inline end, the left, and the Turkish captions stay left-to-right', async () => {
    open({ arabic: true })
    const sheet = await screen.findByRole('dialog', { name: 'أماكن المدينة' })
    expect(document.documentElement.dir).toBe('rtl')
    expect(sheet.parentElement).toHaveClass('justify-end')
    expect(sheet).toHaveClass('border-s')
    const caption = await within(sheet).findByText('Evde kimse yok.')
    expect(caption.closest('[dir]')).toHaveAttribute('dir', 'ltr')
    expect(caption.closest('[lang]')).toHaveAttribute('lang', 'tr')
  })

  test('on the phone it is a bottom sheet', async () => {
    open({ surface: 'phone' })
    const sheet = await screen.findByRole('dialog', { name: 'City places' })
    expect(sheet.parentElement).toHaveClass('items-end')
    expect(sheet).toHaveClass('rounded-t-xl')
  })
})
