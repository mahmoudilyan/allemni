import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { DIALOG_REGISTRY } from '../../app/nav'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { FAKE_GURUS } from '../../test/gurus'
import { renderApp } from '../../test/renderApp'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
  DIALOG_REGISTRY.makeGuru = original.makeGuru
})

const original = { ...DIALOG_REGISTRY }

function open(opts: { arabic?: boolean; surface?: 'desktop' | 'phone'; gurus?: typeof FAKE_GURUS } = {}) {
  const user = opts.arabic ? { ...FAKE_USER, uiLocale: 'ar' as const } : FAKE_USER
  const api = createFakeApi({}, { user, gurus: opts.gurus ?? FAKE_GURUS })
  return renderApp({ api, surface: opts.surface })
}

async function toGurus(user: ReturnType<typeof open>['user'], name = 'Gurus') {
  const nav = await screen.findByRole('navigation')
  await user.click(within(nav).getByRole('button', { name }))
}

const section = (name: string) => within(screen.getByRole('region', { name }))

describe('Gurus', () => {
  test('sits in the sidebar between Watch and Library', async () => {
    open()
    const nav = await screen.findByRole('navigation')
    const [watch, gurus, library] = ['Watch', 'Gurus', 'Library'].map((name) => within(nav).getByRole('button', { name }))
    expect((watch as HTMLElement).compareDocumentPosition(gurus as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect((gurus as HTMLElement).compareDocumentPosition(library as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('the gallery shows your Gurus with the dashed card, then the five presets', async () => {
    const { user } = open()
    await toGurus(user)
    expect(await screen.findByRole('heading', { level: 1, name: 'Gurus' })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Your Gurus' })).toBeInTheDocument()
    const yours = section('Your Gurus')
    expect(yours.getByRole('button', { name: /Nermin Teyze/ })).toHaveTextContent('Yours')
    expect(yours.getByRole('button', { name: /Start blank or copy a preset/ })).toBeInTheDocument()

    const presets = section('From Allemni')
    const cards = presets.getAllByRole('button')
    expect(cards.map((c) => within(c).getByRole('heading').textContent)).toEqual(['Ahmet', 'Lale', 'Deniz', 'Kerem', 'Selin'])
    const ahmet = cards[0] as HTMLElement
    expect(ahmet).toHaveTextContent('Allemni')
    expect(ahmet).toHaveTextContent('CEFR language method')
    expect(ahmet).toHaveTextContent('Role-play partner')
    expect(within(ahmet).getByLabelText('3 YouTube libraries')).toHaveTextContent('3')
    expect(within(ahmet).getByLabelText('2 books')).toHaveTextContent('2')
  })

  test('with no Gurus of your own, Your Gurus is just the dashed card', async () => {
    const { user } = open({ gurus: FAKE_GURUS.filter((g) => g.origin === 'preset') })
    await toGurus(user)
    const yours = within(await screen.findByRole('region', { name: 'Your Gurus' }))
    expect(yours.getAllByRole('button')).toHaveLength(1)
  })

  test('Make a Guru calls the nav action, which opens the registered window', async () => {
    const MakeGuru = vi.fn(() => <p>builder</p>)
    DIALOG_REGISTRY.makeGuru = MakeGuru
    const { user } = open()
    await toGurus(user)
    const make = await screen.findAllByRole('button', { name: /Make a Guru/ })
    expect(make).toHaveLength(2)
    await user.click(make[0] as HTMLElement)
    expect(await screen.findByText('builder')).toBeInTheDocument()
  })

  test('a card opens the profile, with the breadcrumb Gurus / Ahmet', async () => {
    const { user } = open()
    await toGurus(user)
    await user.click(await within(await screen.findByRole('region', { name: 'From Allemni' })).findByRole('button', { name: /Ahmet/ }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Ahmet' })).toBeInTheDocument()
    const banner = screen.getByRole('banner')
    expect(await within(banner).findByText('Ahmet')).toBeInTheDocument()
    expect(within(banner).getByText('Gurus')).toBeInTheDocument()
  })

  test('the palette lists each Guru', async () => {
    const { user } = open()
    await screen.findByRole('navigation')
    await user.keyboard('{Meta>}k{/Meta}')
    const palette = within(await screen.findByRole('dialog', { name: 'Command palette' }))
    await user.type(palette.getByRole('combobox'), 'Nermin')
    await user.click(await palette.findByRole('option', { name: 'Nermin Teyze' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Nermin Teyze' })).toBeInTheDocument()
  })

  test('the phone shows the gallery read-only', async () => {
    const { user } = open({ surface: 'phone' })
    await user.click(await screen.findByRole('button', { name: 'Menu' }))
    await toGurus(user)
    expect(await screen.findByRole('region', { name: 'From Allemni' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Make a Guru/ })).not.toBeInTheDocument()
    expect(screen.getByText('Change this in Allemni on your Mac.')).toBeInTheDocument()
  })

  test('renders right to left in Arabic, with names isolated', async () => {
    const { user } = open({ arabic: true })
    await toGurus(user, 'المرشدون')
    expect(await screen.findByRole('heading', { level: 1, name: 'المرشدون' })).toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    const presets = within(await screen.findByRole('region', { name: 'من علّمني' }))
    expect(presets.getByText('Ahmet').closest('bdi')).not.toBeNull()
  })
})
