import type { AppEvent, LibraryHitDTO, SearchModelDTO, AllemniApi } from '@allemni/contract'
import { act, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import type { Surface } from '../../app/useAppState'
import { createFakeApi, FAKE_PLAN } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { LibrarySearch } from './LibrarySearch'

const MODEL = (status: SearchModelDTO['status']): SearchModelDTO => ({ status, sizeBytes: 118_308_185 })
const NOTE_HIT: LibraryHitDTO = { chunkId: 'c1', sourceId: 's1', sourceTitle: 'Ev notları', kind: 'file', text: 'Evde kimse yok.' }
const CLIP_HIT: LibraryHitDTO = {
  chunkId: 'c2', sourceId: 's2', sourceTitle: 'https://www.youtube.com/@easyturkish', kind: 'youtube', text: 'Evler büyük.',
  clip: { videoId: 'abcDEF12345', title: 'Easy Turkish 12', startMs: 3_400, endMs: 5_200, text: 'Evler büyük.', auto: false },
}

function open(overrides: Partial<AllemniApi>, surface: Surface = 'desktop') {
  const listeners = new Set<(e: AppEvent) => void>()
  const api = Object.assign(createFakeApi(overrides), {
    onEvent(listener: (e: AppEvent) => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  })
  const emit = (event: AppEvent) =>
    act(() => {
      for (const listener of listeners) listener(event)
    })
  return { ...renderApp({ api, surface, screens: { today: LibrarySearch } }), api, emit }
}

describe('LibrarySearch', () => {
  test('searches once typing pauses and says which kind of search ran', async () => {
    const { api, user } = open({ searchLibrary: async () => ({ mode: 'text', hits: [NOTE_HIT] }) })
    await user.type(await screen.findByRole('searchbox', { name: 'Search your materials' }), 'evde')
    expect(await screen.findByText('Evde kimse yok.')).toBeInTheDocument()
    expect(screen.getByText('Ev notları')).toBeInTheDocument()
    expect(screen.getByText('Keyword search')).toBeInTheDocument()
    // Debounced: one call for the whole word, not one per letter.
    expect(api.calls.searchLibrary).toEqual([{ query: 'evde', limit: 10 }])
  })

  test('hybrid results say Smart search', async () => {
    const { user } = open({ searchLibrary: async () => ({ mode: 'hybrid', hits: [NOTE_HIT] }) })
    await user.type(await screen.findByRole('searchbox'), 'ev')
    expect(await screen.findByText('Smart search')).toBeInTheDocument()
  })

  test('a YouTube hit plays its clip in place', async () => {
    const { user } = open({ searchLibrary: async () => ({ mode: 'text', hits: [CLIP_HIT] }) })
    await user.type(await screen.findByRole('searchbox'), 'evler')
    expect(document.querySelector('iframe')).toBeNull()
    await user.click(await screen.findByRole('button', { name: 'Play clip' }))
    expect(document.querySelector('iframe')?.getAttribute('src')).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/abcDEF12345\?/)
  })

  test('a passage reads as the active plan’s language; on a topic plan it keeps its own direction', async () => {
    const turkish = open({ searchLibrary: async () => ({ mode: 'text', hits: [NOTE_HIT] }) })
    await turkish.user.type(await screen.findByRole('searchbox'), 'evde')
    const passage = await screen.findByText('Evde kimse yok.')
    expect([passage.getAttribute('lang'), passage.getAttribute('dir')]).toEqual(['tr', 'ltr'])
    turkish.unmount()

    const base = createFakeApi()
    const state = await base.getAppState()
    const topic = { ...FAKE_PLAN, kind: 'topic' as const, language: null, topic: 'Backend engineering with Go', code: 'GO' }
    const go = open({ getAppState: async () => ({ ...state, plans: [topic] }), searchLibrary: async () => ({ mode: 'text', hits: [NOTE_HIT] }) })
    await go.user.type(await screen.findByRole('searchbox'), 'evde')
    const own = await screen.findByText('Evde kimse yok.')
    expect([own.getAttribute('lang'), own.getAttribute('dir')]).toEqual([null, 'auto'])
  })

  test('no hits says so', async () => {
    const { user } = open({})
    await user.type(await screen.findByRole('searchbox'), 'simit')
    expect(await screen.findByText('Nothing matches “simit” yet.')).toBeInTheDocument()
  })

  test('offers smart search only while the model is not downloaded', async () => {
    const offer = { name: 'Turn on smart search (118 MB download)' }
    const off = open({ getSearchModelStatus: async () => MODEL('not_downloaded') })
    expect(await screen.findByRole('button', offer)).toBeInTheDocument()
    off.unmount()

    const downloading = open({ getSearchModelStatus: async () => MODEL('downloading') })
    expect(await screen.findByRole('progressbar', { name: 'Downloading smart search' })).toBeInTheDocument()
    expect(screen.queryByRole('button', offer)).not.toBeInTheDocument()
    downloading.unmount()

    const failed = open({ getSearchModelStatus: async () => MODEL('failed') })
    expect(await screen.findByText('The smart search download stopped.')).toBeInTheDocument()
    expect(screen.queryByRole('button', offer)).not.toBeInTheDocument()
    failed.unmount()

    const ready = open({ getSearchModelStatus: async () => MODEL('ready') })
    await screen.findByRole('searchbox')
    await act(async () => {})
    expect(ready.api.calls.getSearchModelStatus).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /smart search/ })).not.toBeInTheDocument()
  })

  test('turning it on downloads with progress and can be cancelled', async () => {
    let model = MODEL('not_downloaded')
    const { api, emit, user } = open({
      getSearchModelStatus: async () => model,
      downloadSearchModel: async () => (model = MODEL('downloading')),
      cancelSearchModelDownload: async () => (model = MODEL('not_downloaded')),
    })
    await user.click(await screen.findByRole('button', { name: 'Turn on smart search (118 MB download)' }))
    expect(api.calls.downloadSearchModel).toHaveLength(1)
    emit({ type: 'embed.download', done: 59_154_092, total: 118_308_185, status: 'running' })
    expect(await screen.findByRole('progressbar', { name: 'Downloading smart search' })).toHaveAttribute('aria-valuenow', '50')

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(api.calls.cancelSearchModelDownload).toHaveLength(1)
    expect(await screen.findByRole('button', { name: 'Turn on smart search (118 MB download)' })).toBeInTheDocument()
  })

  test('the phone never offers the download', async () => {
    open({ getSearchModelStatus: async () => MODEL('not_downloaded') }, 'phone')
    await screen.findByRole('searchbox')
    expect(screen.queryByRole('button', { name: /smart search/ })).not.toBeInTheDocument()
  })
})
