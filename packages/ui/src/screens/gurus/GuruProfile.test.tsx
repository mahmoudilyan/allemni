import type { AllemniApi } from '@allemni/contract'
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { DIALOG_REGISTRY } from '../../app/nav'
import { createFakeApi, FAKE_AHMET, FAKE_PLAN, FAKE_USER } from '../../test/fakeApi'
import { FAKE_GURUS, FAKE_HANNA, FAKE_NERMIN } from '../../test/gurus'
import { renderApp } from '../../test/renderApp'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
  DIALOG_REGISTRY.makeGuru = original.makeGuru
  DIALOG_REGISTRY.newPlan = original.newPlan
})

const original = { ...DIALOG_REGISTRY }

async function openProfile(
  name: string,
  opts: { arabic?: boolean; surface?: 'desktop' | 'phone'; overrides?: Partial<AllemniApi>; nerminPlan?: boolean } = {},
) {
  const user = opts.arabic ? { ...FAKE_USER, uiLocale: 'ar' as const } : FAKE_USER
  const api = createFakeApi(opts.overrides, { user, gurus: FAKE_GURUS })
  if (opts.nerminPlan) await api.setPlanGuru({ planId: FAKE_PLAN.id, guruId: FAKE_NERMIN.id })
  const rendered = renderApp({ api, surface: opts.surface })
  if (opts.surface === 'phone') await rendered.user.click(await screen.findByRole('button', { name: opts.arabic ? 'القائمة' : 'Menu' }))
  const nav = await screen.findByRole('navigation')
  await rendered.user.click(within(nav).getByRole('button', { name: opts.arabic ? 'المرشدون' : 'Gurus' }))
  await rendered.user.click(await screen.findByRole('button', { name: new RegExp(name) }))
  await screen.findByRole('heading', { level: 1, name })
  return rendered
}

const tab = (name: string) => screen.getByRole('radio', { name })

describe('GuruProfile', () => {
  test('a preset says so, and its tabs switch with the arrow keys', async () => {
    const { user } = await openProfile('Ahmet')
    expect(screen.getByText('Allemni preset')).toBeInTheDocument()
    expect(screen.getByText('Turkish language teacher', { selector: 'p' })).toBeInTheDocument()
    expect(tab('About')).toHaveAttribute('aria-checked', 'true')
    tab('About').focus()
    await user.keyboard('{ArrowRight}')
    expect(tab('Skills')).toHaveAttribute('aria-checked', 'true')
    expect(tab('Skills')).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(tab('About')).toHaveAttribute('aria-checked', 'true')
  })

  test('About lists who the Guru is, how it teaches, who made it and its plans', async () => {
    const { user } = await openProfile('Ahmet')
    const about = within(screen.getByRole('region', { name: 'About' }))
    const value = (term: string) => about.getByText(term).nextElementSibling
    expect(value('Who')).toHaveTextContent('Turkish language teacher')
    expect(value('Personality')).toHaveAttribute('dir', 'auto')
    expect(value('Speaks')).toHaveTextContent('Turkish · explains in English or Arabic')
    expect(value('Corrections')).toHaveTextContent('Gently, one at a time')
    expect(value('Teaches by')).toHaveTextContent('CEFR language method')
    expect(value('Made by')).toHaveTextContent('Allemni (preset, updates automatically; copy it to change anything)')
    await user.click(about.getByRole('button', { name: 'Turkish' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Turkish' })).toBeInTheDocument()
  })

  test('Skills shows Ready on an active skill and when the others come', async () => {
    const { user } = await openProfile('Ahmet')
    await user.click(tab('Skills'))
    const cefr = screen.getByText('CEFR language method').closest('li') as HTMLElement
    expect(cefr).toHaveTextContent('Method skill · decides how sessions are built')
    expect(cefr).toHaveTextContent('Ready')
    expect(screen.getByText('Role-play partner').closest('li')).toHaveTextContent('Helper skill')
    expect(screen.getByRole('button', { name: /Add a skill from a folder/ })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Gurus' }))
    await user.click(await screen.findByRole('button', { name: /Deniz/ }))
    await user.click(await screen.findByRole('radio', { name: 'Skills' }))
    expect(screen.getByText('Project-based plan').closest('li')).toHaveTextContent('Ready')
    expect(screen.getByText('Code review').closest('li')).toHaveTextContent('Comes later')
  })

  test('Sources lists the declared sources as coming later, then your Library', async () => {
    const { user } = await openProfile('Ahmet')
    await user.click(tab('Sources'))
    const tdk = screen.getByText('TDK dictionary').closest('li') as HTMLElement
    expect(tdk).toHaveTextContent('MCP connection · read-only')
    expect(tdk).toHaveTextContent('Coming in a later plan')
    expect(screen.getByText('Yedi İklim Türkçe A1–B1').closest('li')).toHaveTextContent('Book · searched and cited in answers')
    expect(screen.getByText('Your Library').closest('li')).toHaveTextContent('Every Guru uses your Library for now')
    await user.click(screen.getByRole('link', { name: 'Open Library' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Library' })).toBeInTheDocument()
  })

  test('Voice says when the Guru uses the Settings voice', async () => {
    const { user } = await openProfile('Ahmet')
    await user.click(tab('Voice'))
    expect(screen.getByText('Your voice from Settings')).toBeInTheDocument()
  })

  test('What I know about you is the Guru’s notebook', async () => {
    const { user, api } = await openProfile('Ahmet')
    await user.click(tab('What I know about you'))
    expect(await screen.findByRole('region', { name: 'Recaps' })).toBeInTheDocument()
    expect(screen.getByText('One learner model; each Guru sees it through its own notes. Nothing leaves your Mac.')).toBeInTheDocument()
    expect(api.calls.getMemory).toContainEqual({ guruId: FAKE_AHMET.id })
  })

  test('Plan with opens New plan with this Guru; a Guru for a language Allemni cannot plan yet says so', async () => {
    const NewPlan = vi.fn((p: { guruId?: string }) => <p>new plan with {p.guruId}</p>)
    DIALOG_REGISTRY.newPlan = NewPlan
    const { user } = await openProfile('Ahmet')
    await user.click(await screen.findByRole('button', { name: 'Plan with Ahmet' }))
    expect(await screen.findByText(`new plan with ${FAKE_AHMET.id}`)).toBeInTheDocument()

    // A topic Guru plans topics now; a Guru who speaks no plan language still says so.
    await user.click(screen.getByRole('button', { name: 'Gurus' }))
    await user.click(await screen.findByRole('button', { name: /Deniz/ }))
    expect(await screen.findByRole('button', { name: 'Plan with Deniz' })).toBeInTheDocument()
  })

  test('a Guru who speaks no plan language says plans in it come later', async () => {
    const api = createFakeApi({}, { gurus: [...FAKE_GURUS, { ...FAKE_HANNA, id: '00000000-0000-4000-8000-0000000000e9', name: 'Yuki', speaks: ['ja'] }] })
    const { user } = renderApp({ api })
    const nav = await screen.findByRole('navigation')
    await user.click(within(nav).getByRole('button', { name: 'Gurus' }))
    await user.click(await screen.findByRole('button', { name: /Yuki/ }))
    expect(await screen.findByText('Plans in Japanese come in a later plan.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Plan with Yuki' })).not.toBeInTheDocument()
  })

  test('a preset has no Edit or Delete', async () => {
    await openProfile('Ahmet')
    expect(screen.queryByRole('button', { name: 'More for Ahmet' })).not.toBeInTheDocument()
  })

  test('your Guru can be edited and deleted; deleting says which plans go back to Ahmet', async () => {
    const MakeGuru = vi.fn((p: { editId?: string }) => <p>editing {p.editId}</p>)
    DIALOG_REGISTRY.makeGuru = MakeGuru
    const { user, api } = await openProfile('Nermin Teyze', { nerminPlan: true })
    expect(screen.getByText('Your Guru')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'More for Nermin Teyze' }))
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }))
    expect(await screen.findByText(`editing ${FAKE_NERMIN.id}`)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'More for Nermin Teyze' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Delete Nermin Teyze?' }))
    expect(dialog.getByText(/1 plan goes back to Ahmet/)).toBeInTheDocument()
    await user.click(dialog.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(api.calls.deleteGuru).toEqual([{ id: FAKE_NERMIN.id }]))
    expect(await screen.findByRole('heading', { level: 1, name: 'Gurus' })).toBeInTheDocument()
    expect(screen.queryByText('Nermin Teyze')).not.toBeInTheDocument()
  })

  // It used to wait for every Guru query to refetch first, which on a loaded machine outlasted the test's wait.
  test('deleting goes back to the gallery at once, without waiting for the refetches', async () => {
    // After the delete, the app state never comes back.
    let calls: Record<string, unknown[]> | null = null
    const base = createFakeApi({}, { gurus: FAKE_GURUS })
    const slow: Partial<AllemniApi> = {
      getAppState: () => (calls?.['deleteGuru']?.length ? new Promise(() => {}) : base.getAppState()),
    }
    const { user, api } = await openProfile('Nermin Teyze', { overrides: slow })
    calls = api.calls
    await user.click(screen.getByRole('button', { name: 'More for Nermin Teyze' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Delete Nermin Teyze?' }))
    await user.click(dialog.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Gurus' })).toBeInTheDocument()
    expect(screen.queryByText('Nermin Teyze')).not.toBeInTheDocument()
  })

  test('the phone shows the profile read-only', async () => {
    const { user } = await openProfile('Nermin Teyze', { surface: 'phone' })
    expect(screen.queryByRole('button', { name: 'More for Nermin Teyze' })).not.toBeInTheDocument()
    await user.click(tab('Voice'))
    expect(screen.queryByRole('button', { name: 'Change' })).not.toBeInTheDocument()
    expect(screen.getByText('Change this in Allemni on your Mac.')).toBeInTheDocument()
  })

  test('renders right to left in Arabic, the name isolated', async () => {
    await openProfile('Ahmet', { arabic: true })
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    expect(screen.getByRole('heading', { level: 1, name: 'Ahmet' }).querySelector('bdi')).not.toBeNull()
    expect(screen.getByText('مرشد جاهز من علّمني')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'ما أعرفه عنك' })).toBeInTheDocument()
  })
})
