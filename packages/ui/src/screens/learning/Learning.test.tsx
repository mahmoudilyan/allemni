import { screen, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_PLAN, FAKE_TOPIC_PLAN } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'

async function openLearning(user: UserEvent) {
  const nav = await screen.findByRole('navigation', { name: 'Main' })
  await user.click(within(nav).getByRole('button', { name: 'Learning' }))
  return screen.findByRole('heading', { level: 1, name: 'Learning' })
}

describe('Learning hub', () => {
  test('Learn a Language and Master a Topic are ready and open the New plan window; the others are for later', async () => {
    const { user } = renderApp()
    await openLearning(user)
    const main = screen.getByRole('main')

    for (const later of ['Read with a Guru', 'Practice']) {
      const title = within(main).getByRole('heading', { level: 3, name: later })
      expect(title.closest('button')).toBeNull()
      expect(title.parentElement).toHaveTextContent('Later')
    }
    const language = within(main).getByRole('button', { name: 'Learn a Language' })
    expect(within(main).getByRole('heading', { level: 3, name: 'Learn a Language' }).parentElement).toHaveTextContent('Ready')
    await user.click(language)
    expect(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Learn a language/ })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Close' }))

    expect(within(main).getByRole('heading', { level: 3, name: 'Master a Topic' }).parentElement).toHaveTextContent('Ready')
    await user.click(within(main).getByRole('button', { name: 'Master a Topic' }))
    expect(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Master a topic/ })).toHaveAttribute('aria-pressed', 'true')
  })

  test('Plans in progress lists each plan; opening one makes it active and shows its roadmap', async () => {
    const second = { ...FAKE_PLAN, id: '00000000-0000-4000-8000-0000000000b2', targetLevel: 'B1', active: false, progress: { mastered: 31, total: 50, currentLevel: 'A2' } }
    let active = FAKE_PLAN.id
    const base = createFakeApi()
    const plans = () => [FAKE_PLAN, second].map((p) => ({ ...p, active: p.id === active }))
    const api = createFakeApi({
      async getAppState() {
        return { ...(await base.getAppState()), plans: plans(), activePlanId: active }
      },
      async setActivePlan({ id }) {
        active = id
        return plans()
      },
    })
    const { user } = renderApp({ api, screens: { plan: () => <p data-testid="plan" /> } })
    await openLearning(user)

    const panel = screen.getByRole('region', { name: 'Plans in progress' })
    expect(panel).toHaveTextContent('2 plans')
    const rows = within(panel).getAllByRole('button', { name: /^Turkish/ })
    expect(rows[1]).toHaveTextContent('A2 → B1 · 20 min/day')
    expect(rows[1]).toHaveTextContent('62%')
    await user.click(rows[1] as HTMLElement)

    expect(await screen.findByTestId('plan')).toBeInTheDocument()
    expect(api.calls.setActivePlan).toEqual([{ id: second.id }])
  })

  test('a topic plan reads by its stages (Basics → Applied) and has the topic tile', async () => {
    const base = createFakeApi()
    const api = createFakeApi({
      async getAppState() {
        return { ...(await base.getAppState()), plans: [FAKE_PLAN, { ...FAKE_TOPIC_PLAN, active: false }] }
      },
    })
    const { user } = renderApp({ api })
    await openLearning(user)
    const panel = screen.getByRole('region', { name: 'Plans in progress' })
    const row = within(panel).getByRole('button', { name: /^Backend with Go/ })
    expect(row).toHaveTextContent('Basics → Applied · 20 min/day')
    expect(row).not.toHaveTextContent('basics')
    expect(within(row).getByText('GO')).toHaveClass('bg-tile-b')
    expect(within(within(panel).getByRole('button', { name: /^Turkish/ })).getByText('TR')).toHaveClass('bg-tile-a')
  })

  test('with no plans, the list is left out', async () => {
    const base = createFakeApi()
    const api = createFakeApi({
      async getAppState() {
        return { ...(await base.getAppState()), goal: null, plans: [], activePlanId: null }
      },
    })
    const { user } = renderApp({ api })
    await openLearning(user)
    expect(screen.queryByRole('region', { name: 'Plans in progress' })).not.toBeInTheDocument()
  })

  test('an archived plan moves to the Archived group and comes back from there', async () => {
    const { user, api } = renderApp()
    await openLearning(user)
    const panel = screen.getByRole('region', { name: 'Plans in progress' })
    await user.click(within(panel).getByRole('button', { name: 'Actions for Turkish' }))
    await user.click(screen.getByRole('menuitem', { name: 'Archive' }))

    const group = await screen.findByRole('group', { name: 'Archived · 1' })
    expect(api.calls.archivePlan).toEqual([{ id: FAKE_PLAN.id }])
    expect(screen.queryByRole('region', { name: 'Plans in progress' })).not.toBeInTheDocument()
    await user.click(within(group).getByText('Archived · 1'))
    await user.click(within(group).getByRole('button', { name: 'Actions for Turkish' }))
    expect(screen.getByRole('menuitem', { name: 'Unarchive' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Archive' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: 'Unarchive' }))

    expect(await screen.findByRole('region', { name: 'Plans in progress' })).toHaveTextContent('Turkish')
    expect(api.calls.unarchivePlan).toEqual([{ id: FAKE_PLAN.id }])
    expect(screen.queryByRole('group', { name: /Archived/ })).not.toBeInTheDocument()
  })
})
