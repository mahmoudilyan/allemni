import { ApiError, type AppEvent, type LibraryHitDTO, type SourceDTO, SUGGESTED_CHANNELS, type AllemniApi } from '@allemni/contract'
import { act, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import type { Surface } from '../../app/useAppState'
import { createFakeApi, FAKE_PLAN, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'

const FILE: SourceDTO = {
  id: '00000000-0000-4000-8000-0000000000c1',
  kind: 'file',
  title: 'Ev notları',
  uri: '/Users/me/notes.md',
  language: 'tr',
  planId: FAKE_PLAN.id,
  items: 0,
  embedded: 0,
  status: 'indexing',
  error: null,
  note: null,
  license: null,
  createdAt: '2026-11-12T09:00:00.000Z',
}

const LONG_URL = 'https://www.youtube.com/playlist?list=PLaVeryLongPlaylistIdentifierThatHasNoSpacesAnywhereInItAtAll1234567890'
const HIT: LibraryHitDTO = { chunkId: 'c1', sourceId: FILE.id, sourceTitle: 'Ev notları', kind: 'file', text: 'Evde kimse yok.' }

// An api that can push main-process events, as the preload bridge does.
function withEvents(overrides: Partial<AllemniApi>, arabic = false) {
  const listeners = new Set<(e: AppEvent) => void>()
  const user = arabic ? { ...FAKE_USER, uiLocale: 'ar' as const, explanationLocale: 'ar' as const } : FAKE_USER
  const api = Object.assign(createFakeApi(overrides, { user }), {
    onEvent(listener: (e: AppEvent) => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  })
  const emit = (event: AppEvent) =>
    act(() => {
      for (const listener of listeners) listener(event)
    })
  return { api, emit }
}

async function openLibrary(overrides: Partial<AllemniApi> = {}, opts: { arabic?: boolean; surface?: Surface } = {}) {
  const { api, emit } = withEvents(overrides, opts.arabic)
  const rendered = renderApp({ api, surface: opts.surface })
  const nav = await screen.findByRole('navigation')
  const name = opts.arabic ? 'المكتبة' : 'Library'
  await rendered.user.click(within(nav).getByRole('button', { name }))
  const main = within(screen.getByRole('main'))
  await main.findByRole('heading', { level: 1, name })
  return { ...rendered, api, emit, main }
}

afterEach(() => {
  history.replaceState(null, '', location.pathname)
})

describe('Library', () => {
  test('the Files tile adds the chosen files, which show Indexing until their progress event says ok', async () => {
    let sources: SourceDTO[] = []
    const { main, user, api, emit } = await openLibrary({
      listSources: async () => sources,
      addFiles: async () => {
        sources = [FILE]
        return sources
      },
    })
    expect(await main.findByText('Nothing added yet')).toBeInTheDocument()

    await user.click(main.getByRole('button', { name: /^Files/ }))
    expect(api.calls.addFiles).toHaveLength(1)
    const row = within((await main.findByText('Ev notları')).closest('tr') as HTMLElement)
    expect(row.getByText('Indexing')).toBeInTheDocument()

    sources = [{ ...FILE, status: 'ready', items: 12 }]
    emit({ type: 'library.progress', sourceId: FILE.id, phase: 'parse', done: 1, total: 1, status: 'ok' })
    expect(await row.findByText('Ready')).toBeInTheDocument()
    expect(row.getByText('12 passages')).toBeInTheDocument()
  })

  test('the YouTube dialog rejects a link that isn’t YouTube before calling the Mac', async () => {
    const { main, user, api } = await openLibrary()
    await user.click(main.getByRole('button', { name: /^YouTube/ }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Add from YouTube' }))
    expect(dialog.getByText('Captions are fetched on this Mac for your own study. The videos are never downloaded.')).toBeInTheDocument()
    const link = dialog.getByRole('textbox', { name: 'Channel, playlist or video link' })

    await user.type(link, 'https://vimeo.com/x')
    await user.click(dialog.getByRole('button', { name: 'Add' }))
    expect(dialog.getByText('Enter a youtube.com or youtu.be link')).toBeInTheDocument()
    expect(link).toHaveAttribute('aria-invalid', 'true')
    expect(api.calls.addYouTube).toHaveLength(0)

    await user.clear(link)
    await user.type(link, 'https://www.youtube.com/@easyturkish')
    await user.click(dialog.getByRole('switch', { name: 'Also use auto-generated captions' }))
    await user.click(dialog.getByRole('button', { name: 'Add' }))
    expect(api.calls.addYouTube).toEqual([{ url: 'https://www.youtube.com/@easyturkish', autoCaptions: true }])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('without yt-dlp the YouTube dialog says how to install it', async () => {
    const { main, user } = await openLibrary({
      addYouTube: async () => {
        throw new ApiError('not_ready', 'yt_dlp_missing')
      },
    })
    await user.click(main.getByRole('button', { name: /^YouTube/ }))
    const dialog = within(await screen.findByRole('dialog'))
    await user.type(dialog.getByRole('textbox'), 'https://youtu.be/abcDEF12345')
    await user.click(dialog.getByRole('button', { name: 'Add' }))
    expect(await dialog.findByText('Install yt-dlp first:')).toBeInTheDocument()
    expect(dialog.getByText('brew install yt-dlp')).toHaveAttribute('dir', 'ltr')
  })

  test('the YouTube dialog lists the suggested channels, each added in one click', async () => {
    let sources: SourceDTO[] = []
    const { main, user, api } = await openLibrary({
      listSources: async () => sources,
      addSuggestedChannels: async ({ id } = {}) => {
        const channel = SUGGESTED_CHANNELS.find((c) => c.id === id)
        sources = channel ? [{ ...FILE, kind: 'youtube', title: channel.title, uri: channel.url }] : []
        return sources
      },
    })
    await user.click(main.getByRole('button', { name: /^YouTube/ }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Add from YouTube' }))
    const list = within(dialog.getByRole('list', { name: 'Suggested channels' }))
    expect(list.getAllByRole('listitem')).toHaveLength(SUGGESTED_CHANNELS.length)
    const [first] = SUGGESTED_CHANNELS
    if (!first) throw new Error('no channels')
    expect(list.getByText(first.why.en)).toBeInTheDocument()

    await user.click(list.getByRole('button', { name: `Add ${first.title}` }))
    expect(api.calls.addSuggestedChannels).toEqual([{ id: first.id }])
    expect(await list.findByText('Added')).toBeInTheDocument()
    expect(list.queryByRole('button', { name: `Add ${first.title}` })).toBeNull()
    // The dialog stays open for the next one; the link form below is untouched.
    expect(dialog.getByRole('button', { name: 'Add' })).toBeInTheDocument()
  })

  test('a suggested channel whose import failed offers Try again; without yt-dlp the dialog says how to install it', async () => {
    const [first] = SUGGESTED_CHANNELS
    if (!first) throw new Error('no channels')
    const failed: SourceDTO = { ...FILE, kind: 'youtube', title: first.title, uri: first.url, status: 'failed', error: 'yt_dlp_missing' }
    const { main, user } = await openLibrary({
      listSources: async () => [failed],
      addSuggestedChannels: async () => {
        throw new ApiError('not_ready', 'yt_dlp_missing')
      },
    })
    await user.click(main.getByRole('button', { name: /^YouTube/ }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Add from YouTube' }))
    await user.click(await dialog.findByRole('button', { name: `Try again: ${first.title}` }))
    expect(await dialog.findByText('Install yt-dlp first:')).toBeInTheDocument()
  })

  test('in Arabic the suggested channels explain themselves in Arabic, names left-to-right', async () => {
    const { main, user } = await openLibrary({}, { arabic: true })
    await user.click(main.getByRole('button', { name: /^يوتيوب/ }))
    const dialog = within(await screen.findByRole('dialog'))
    const [first] = SUGGESTED_CHANNELS
    if (!first) throw new Error('no channels')
    expect(await dialog.findByText(first.why.ar)).toBeInTheDocument()
    expect(dialog.getByText(first.title)).toHaveAttribute('dir', 'ltr')
  })

  test('the web page dialog only accepts http and https addresses', async () => {
    const { main, user, api } = await openLibrary()
    await user.click(main.getByRole('button', { name: /^Web page/ }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Add a web page' }))
    const address = dialog.getByRole('textbox', { name: 'Page address' })
    await user.type(address, 'file:///etc/passwd')
    await user.click(dialog.getByRole('button', { name: 'Add' }))
    expect(dialog.getByText('Enter an address that starts with https://')).toBeInTheDocument()
    expect(api.calls.addWebPage).toHaveLength(0)

    await user.clear(address)
    await user.type(address, 'https://www.bbc.com/turkce/articles/1')
    await user.click(dialog.getByRole('button', { name: 'Add' }))
    expect(api.calls.addWebPage).toEqual([{ url: 'https://www.bbc.com/turkce/articles/1' }])
  })

  test('a YouTube source with some uncaptioned videos says how many had captions', async () => {
    const youtube: SourceDTO = { ...FILE, kind: 'youtube', title: LONG_URL, status: 'ready', items: 240, note: { listed: 15, withCaptions: 12 } }
    const { main } = await openLibrary({ listSources: async () => [youtube] })
    expect(await main.findByText('12 of 15 videos had Turkish captions')).toBeInTheDocument()
  })

  test('a failed source says why', async () => {
    const failed: SourceDTO = { ...FILE, kind: 'youtube', title: LONG_URL, status: 'failed', error: 'no_captions' }
    const { main } = await openLibrary({ listSources: async () => [failed] })
    expect(await main.findByText('None of these videos has Turkish captions.')).toBeInTheDocument()
    expect(main.getByText('Failed')).toBeInTheDocument()
  })

  test('removing a source asks first; Cancel keeps it', async () => {
    let sources: SourceDTO[] = [{ ...FILE, status: 'ready', items: 3 }]
    const { main, user, api } = await openLibrary({
      listSources: async () => sources,
      removeSource: async () => {
        sources = []
        return sources
      },
    })
    await user.click(await main.findByRole('button', { name: 'Remove Ev notları' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Remove this source?' }))
    await user.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(main.getByText('Ev notları')).toBeInTheDocument()
    expect(api.calls.removeSource).toHaveLength(0)

    await user.click(main.getByRole('button', { name: 'Remove Ev notları' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }))
    expect(api.calls.removeSource).toEqual([{ id: FILE.id }])
    expect(await main.findByText('Nothing added yet')).toBeInTheDocument()
  })

  test('on the phone there is nothing to add, remove or download, and search still works', async () => {
    const { main, user, api } = await openLibrary(
      { listSources: async () => [{ ...FILE, status: 'ready', items: 3 }], searchLibrary: async () => ({ mode: 'text', hits: [HIT] }) },
      { surface: 'phone' },
    )
    await main.findByText('Ev notları')
    expect(main.queryByRole('button', { name: /^Files/ })).not.toBeInTheDocument()
    expect(main.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument()
    expect(main.queryByRole('button', { name: /smart search/ })).not.toBeInTheDocument()

    await user.type(main.getByRole('searchbox', { name: 'Search your materials' }), 'ev')
    expect(await main.findByText('Evde kimse yok.')).toBeInTheDocument()
    expect(api.calls.searchLibrary).toEqual([{ query: 'ev', limit: 10 }])
  })

  test('in Arabic, Turkish snippets stay left-to-right and a long link wraps', async () => {
    const youtube: SourceDTO = { ...FILE, kind: 'youtube', title: LONG_URL, status: 'ready', items: 240 }
    const { main, user } = await openLibrary(
      { listSources: async () => [youtube], searchLibrary: async () => ({ mode: 'text', hits: [HIT] }) },
      { arabic: true },
    )
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    const title = await main.findByText(LONG_URL)
    expect(title).toHaveClass('break-words')
    expect(title).toHaveAttribute('dir', 'auto')

    await user.type(main.getByRole('searchbox', { name: 'ابحث في موادك' }), 'ev')
    const snippet = await main.findByText('Evde kimse yok.')
    expect(snippet).toHaveAttribute('dir', 'ltr')
    expect(snippet).toHaveAttribute('lang', 'tr')
  })
})
