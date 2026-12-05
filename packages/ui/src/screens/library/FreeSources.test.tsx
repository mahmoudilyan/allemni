import type { AppEvent, FreeSourceDTO, SourceDTO, AllemniApi } from '@allemni/contract'
import { act, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { FreeSources } from './FreeSources'

const TATOEBA: FreeSourceDTO = {
  id: 'tatoeba', title: 'Tatoeba', license: 'CC BY 2.0 FR', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/fr/',
  sizeBytes: 44_903_242, installed: false, status: 'idle', error: null,
}
const KAIKKI: FreeSourceDTO = {
  id: 'wiktionary', title: 'Wiktionary (Kaikki)', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  sizeBytes: 462_889_173, installed: false, status: 'idle', error: null,
}
const TATOEBA_ROW: SourceDTO = {
  id: '00000000-0000-4000-8000-0000000000d1', kind: 'tatoeba', title: 'Tatoeba', uri: null, language: 'tr', planId: null,
  items: 0, embedded: 0, status: 'indexing', error: null, note: null, license: 'CC BY 2.0 FR', createdAt: '2026-11-12T09:00:00.000Z',
}

function open(overrides: Partial<AllemniApi>, arabic = false) {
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
  const rendered = renderApp({ api, screens: { today: () => <FreeSources onClose={() => undefined} /> } })
  return { ...rendered, api, emit }
}

const row = async (title: string) => within((await screen.findByRole('heading', { name: title })).closest('li') as HTMLElement)

describe('FreeSources', () => {
  test('each source shows its size and licence before anything downloads', async () => {
    open({ getFreeSources: async () => [TATOEBA, KAIKKI] })
    const tatoeba = await row('Tatoeba')
    expect(tatoeba.getByText('45 MB download')).toBeInTheDocument()
    expect(tatoeba.getByRole('link', { name: 'CC BY 2.0 FR' })).toHaveAttribute('href', TATOEBA.licenseUrl)
    expect((await row('Wiktionary (Kaikki)')).getByText('Large download (463 MB)')).toBeInTheDocument()

    const cv = await row('Common Voice')
    expect(cv.getByText('Choose the folder you downloaded from Mozilla Common Voice')).toBeInTheDocument()
    expect(cv.getByRole('link', { name: 'Get it from Mozilla' })).toHaveAttribute('href', 'https://commonvoice.mozilla.org/datasets')
  })

  test('install shows progress from the Mac, then Installed', async () => {
    let free = [TATOEBA]
    let sources: SourceDTO[] = []
    const { api, emit, user } = open({
      getFreeSources: async () => free,
      listSources: async () => sources,
      installFreeSource: async () => {
        free = [{ ...TATOEBA, status: 'running' }]
        sources = [TATOEBA_ROW]
        return free
      },
    })
    await user.click((await row('Tatoeba')).getByRole('button', { name: 'Install' }))
    expect(api.calls.installFreeSource).toEqual([{ id: 'tatoeba' }])
    const tatoeba = await row('Tatoeba')
    expect(await tatoeba.findByRole('button', { name: 'Cancel' })).toBeInTheDocument()

    await screen.findByRole('progressbar', { name: 'Installing Tatoeba' })
    emit({ type: 'library.progress', sourceId: TATOEBA_ROW.id, phase: 'download', done: 40, total: 100, status: 'running' })
    expect(await screen.findByRole('progressbar', { name: 'Installing Tatoeba' })).toHaveAttribute('aria-valuenow', '40')

    free = [{ ...TATOEBA, status: 'ready', installed: true }]
    emit({ type: 'library.progress', sourceId: TATOEBA_ROW.id, phase: 'parse', done: 100, total: 100, status: 'ok' })
    expect(await tatoeba.findByText('Installed')).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })

  test('cancel stops a running install', async () => {
    const { api, user } = open({ getFreeSources: async () => [{ ...TATOEBA, status: 'running' }] })
    await user.click((await row('Tatoeba')).getByRole('button', { name: 'Cancel' }))
    expect(api.calls.cancelFreeSource).toEqual([{ id: 'tatoeba' }])
  })

  test('a failed install says why, and Try again starts it again', async () => {
    const { api, user } = open({ getFreeSources: async () => [{ ...KAIKKI, status: 'failed', error: 'network' }] })
    const kaikki = await row('Wiktionary (Kaikki)')
    expect(kaikki.getByText('The download stopped. Check your connection and try again.')).toBeInTheDocument()
    await user.click(kaikki.getByRole('button', { name: 'Try again' }))
    expect(api.calls.installFreeSource).toEqual([{ id: 'wiktionary' }])
  })

  test('Common Voice opens the folder picker on the Mac', async () => {
    const { api, user } = open({})
    await user.click((await row('Common Voice')).getByRole('button', { name: 'Choose folder' }))
    expect(api.calls.addCommonVoice).toHaveLength(1)
  })

  test('renders in Arabic', async () => {
    open({ getFreeSources: async () => [TATOEBA] }, true)
    expect(await screen.findByRole('dialog', { name: 'مصادر مجانية' })).toBeInTheDocument()
    expect((await row('Tatoeba')).getByRole('button', { name: 'ثبّت' })).toBeInTheDocument()
  })
})
