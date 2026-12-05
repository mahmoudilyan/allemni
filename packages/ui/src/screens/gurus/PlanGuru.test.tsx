import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_PLAN, FAKE_TOPIC_PLAN, FAKE_USER } from '../../test/fakeApi'
import { FAKE_GURUS, FAKE_NERMIN } from '../../test/gurus'
import { renderApp } from '../../test/renderApp'
import { Roadmap } from '../roadmap/Roadmap'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

function open(surface: 'desktop' | 'phone' = 'desktop', arabic = false) {
  const user = arabic ? { ...FAKE_USER, uiLocale: 'ar' as const } : FAKE_USER
  const api = createFakeApi({}, { user, gurus: FAKE_GURUS })
  return renderApp({ api, surface, screens: { today: Roadmap } })
}

const panel = async () => within(await screen.findByRole('region', { name: 'Guru' }))

describe('PlanGuru', () => {
  test('the plan page shows its Guru with Open and Change', async () => {
    const { user } = open()
    const guru = await panel()
    expect(guru.getByText('Ahmet')).toBeInTheDocument()
    expect(guru.getByText('Turkish language teacher')).toBeInTheDocument()
    await user.click(guru.getByRole('button', { name: 'Open' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Ahmet' })).toBeInTheDocument()
  })

  test('Change offers the Gurus who speak the plan’s language; saving gives the plan Nermin', async () => {
    const { user, api } = open()
    await user.click((await panel()).getByRole('button', { name: 'Change' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Who teaches Turkish?' }))
    const choose = within(dialog.getByRole('radiogroup', { name: 'Gurus who teach Turkish' }))
    expect(choose.getByRole('radio', { name: /Ahmet/ })).toBeChecked()
    expect(choose.getByRole('radio', { name: /Nermin Teyze/ })).not.toBeChecked()
    expect(choose.queryByRole('radio', { name: /Deniz/ })).not.toBeInTheDocument()
    const cannot = within(dialog.getByRole('group', { name: 'Can’t teach Turkish yet' }))
    expect(cannot.getByRole('radio', { name: /Deniz/ })).toBeDisabled()
    expect(dialog.getByText('Progress, cards and notes stay with you.')).toBeInTheDocument()

    await user.click(choose.getByRole('radio', { name: /Nermin Teyze/ }))
    await user.click(dialog.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.calls.setPlanGuru).toEqual([{ planId: FAKE_PLAN.id, guruId: FAKE_NERMIN.id }]))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await (await panel()).findByText('Nermin Teyze')).toBeInTheDocument()
  })

  test('a topic plan offers the Gurus with a topic method; Ahmet can’t teach it', async () => {
    const api = createFakeApi({}, { gurus: FAKE_GURUS, plans: [{ ...FAKE_TOPIC_PLAN, active: true }] })
    const { user } = renderApp({ api, screens: { today: Roadmap } })
    await user.click((await panel()).getByRole('button', { name: 'Change' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Who teaches Backend with Go?' }))
    const choose = within(dialog.getByRole('radiogroup', { name: 'Gurus who teach Backend engineering with Go' }))
    expect(choose.getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual([
      expect.stringContaining('Deniz'), expect.stringContaining('Kerem'), expect.stringContaining('Selin'),
    ])
    expect(choose.getByRole('radio', { name: /Deniz/ })).toBeChecked()
    const cannot = within(dialog.getByRole('group', { name: 'Can’t teach this plan' }))
    expect(cannot.getByRole('radio', { name: /Ahmet/ })).toBeDisabled()
    expect(cannot.getByRole('radio', { name: /Lale/ })).toBeDisabled()
  })

  test('the phone has no Change', async () => {
    open('phone')
    const guru = await panel()
    expect(guru.getByRole('button', { name: 'Open' })).toBeInTheDocument()
    expect(guru.queryByRole('button', { name: 'Change' })).not.toBeInTheDocument()
    expect(guru.getByText('Change this in Allemni on your Mac.')).toBeInTheDocument()
  })

  test('Arabic', async () => {
    open('desktop', true)
    const guru = within(await screen.findByRole('region', { name: 'المرشد' }))
    expect(guru.getByText('Ahmet').closest('bdi')).not.toBeNull()
    expect(guru.getByRole('button', { name: 'تغيير' })).toBeInTheDocument()
  })
})
