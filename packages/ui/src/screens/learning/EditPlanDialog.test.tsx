import { screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_PLAN, FAKE_TOPIC_PLAN } from '../../test/fakeApi'
import { FAKE_GURUS } from '../../test/gurus'
import { renderApp } from '../../test/renderApp'

async function openEdit(user: UserEvent, plan = 'Turkish') {
  const nav = await screen.findByRole('navigation', { name: 'Main' })
  await user.click(within(nav).getByRole('button', { name: 'Learning' }))
  const panel = await screen.findByRole('region', { name: 'Plans in progress' })
  await user.click(within(panel).getByRole('button', { name: `Actions for ${plan}` }))
  await user.click(screen.getByRole('menuitem', { name: 'Edit plan' }))
  return screen.findByRole('dialog', { name: 'Edit plan' })
}

describe('Edit plan dialog', () => {
  test('starts from the plan and saves name, target, minutes and explanation language', async () => {
    const { user, api } = renderApp()
    const dialog = await openEdit(user)
    const name = within(dialog).getByRole('textbox', { name: 'Name' })
    expect(name).toHaveValue('')
    expect(name).toHaveAttribute('placeholder', 'Turkish')
    expect(within(dialog).getByRole('radio', { name: 'A2' })).toBeChecked()

    await user.type(name, '  Trip to Izmir ')
    await user.click(within(dialog).getByRole('radio', { name: 'B1' }))
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Explanations in' }), 'ar')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(api.calls.updatePlan).toEqual([{ id: FAKE_PLAN.id, name: 'Trip to Izmir', targetLevel: 'B1', minutesPerDay: 20, explanationLocale: 'ar' }])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Plans in progress' })).toHaveTextContent('Trip to Izmir')
  })

  test("shows the learner's details and saves edited interests, native language and purpose", async () => {
    const { user, api } = renderApp()
    const dialog = await openEdit(user)
    const native = within(dialog).getByRole('combobox', { name: 'Your native language' })
    expect(native).toHaveValue('')
    const interests = within(dialog).getByRole('group', { name: 'Interests' })
    expect(interests).toHaveTextContent('0 of 5')

    await user.selectOptions(native, 'ar')
    await user.click(within(dialog).getByRole('radio', { name: 'Family' }))
    await user.click(within(interests).getByRole('button', { name: 'Food' }))
    await user.click(within(interests).getByRole('button', { name: 'TV series' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(api.calls.updatePlan).toEqual([
      expect.objectContaining({ id: FAKE_PLAN.id, nativeLanguage: 'ar', purpose: 'family', interests: ['food', 'tv-series'] }),
    ])
    expect(api.calls.updatePlan[0]).not.toHaveProperty('targetDate')
  })

  test('an empty name goes back to the language name', async () => {
    const { user, api } = renderApp()
    const dialog = await openEdit(user)
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(api.calls.updatePlan).toEqual([expect.objectContaining({ name: null })])
  })

  test('Cancel changes nothing', async () => {
    const { user, api } = renderApp()
    const dialog = await openEdit(user)
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'x')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(api.calls.updatePlan).toEqual([])
  })

  test('a topic plan the AI writes aims at a stage; every stage is offered by name', async () => {
    const api = createFakeApi({}, { gurus: FAKE_GURUS, plans: [{ ...FAKE_TOPIC_PLAN, active: true }] })
    const { user } = renderApp({ api })
    const dialog = within(await openEdit(user, 'Backend with Go'))
    expect(within(dialog.getByRole('radiogroup', { name: 'Reach level' })).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Basics', 'Core', 'Applied', 'Mastery'])
    expect(dialog.getByRole('radio', { name: 'Applied' })).toBeChecked()
    await user.click(dialog.getByRole('radio', { name: 'Mastery' }))
    await user.click(dialog.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.calls.updatePlan).toEqual([expect.objectContaining({ id: FAKE_TOPIC_PLAN.id, targetLevel: 'mastery' })]))
  })
})
