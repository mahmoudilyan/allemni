import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { createFakeApi } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

describe('Delete plan dialog', () => {
  test('says what goes and what stays, in English', async () => {
    const { user, api } = renderApp()
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    await user.click(await within(nav).findByRole('button', { name: 'Actions for Turkish' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))

    const dialog = await screen.findByRole('dialog', { name: 'Delete “Turkish”?' })
    expect(dialog).toHaveTextContent('Its summaries, memory and plan materials are removed. What you’ve learned in Turkish stays.')
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(api.calls.deletePlan).toEqual([])
  })

  test('says it in Arabic, naming a renamed plan by its name and the language by its own', async () => {
    const base = createFakeApi()
    const api = createFakeApi({
      async getAppState() {
        const state = await base.getAppState()
        return { ...state, plans: state.plans.map((p) => ({ ...p, name: 'رحلة', customName: 'رحلة' })) }
      },
    })
    const { user } = renderApp({ api })
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    await user.click(within(nav).getByRole('radio', { name: 'العربية' }))
    await user.click(await within(nav).findByRole('button', { name: 'إجراءات رحلة' }))
    await user.click(screen.getByRole('menuitem', { name: 'حذف' }))

    const dialog = await screen.findByRole('dialog', { name: 'حذف «رحلة»؟' })
    expect(dialog).toHaveTextContent('تُحذف ملخصاتها وذاكرتها ومواد الخطة. ما تعلّمته في التركية يبقى معك.')
    expect(within(dialog).getByRole('button', { name: 'حذف الخطة' })).toBeInTheDocument()
  })

  test('a failed delete keeps the dialog open with a retryable message', async () => {
    const api = createFakeApi({
      async deletePlan() {
        throw new Error('offline')
      },
    })
    const { user } = renderApp({ api })
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    await user.click(await within(nav).findByRole('button', { name: 'Actions for Turkish' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Delete plan' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The plan was not deleted. Try again.')
  })
})
