import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import type { PlanDTO } from '@allemni/contract'
import { afterEach, describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_PLAN, FAKE_TOPIC_PLAN } from '../test/fakeApi'
import { renderApp } from '../test/renderApp'
import { useNav } from './useAppState'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

const Marker = ({ id }: { id: string }) => <p data-testid={id} />
const screens = { today: () => <Marker id="today" />, plan: () => <Marker id="plan" /> }

const SECOND: PlanDTO = {
  ...FAKE_PLAN,
  id: '00000000-0000-4000-8000-0000000000b2',
  targetLevel: 'B1',
  progress: { mastered: 31, total: 50, currentLevel: 'A2' },
  active: false,
}

// Two Turkish plans; the active one follows setActivePlan, as the real service does.
function twoPlans() {
  let active = FAKE_PLAN.id
  const base = createFakeApi()
  const plans = () => [FAKE_PLAN, SECOND].map((p) => ({ ...p, active: p.id === active }))
  return createFakeApi({
    async getAppState() {
      return { ...(await base.getAppState()), plans: plans(), activePlanId: active }
    },
    async setActivePlan({ id }) {
      active = id
      return plans()
    },
  })
}

describe('Sidebar', () => {
  test('lists each plan with its language code, name and level · percent', async () => {
    renderApp({ api: twoPlans(), screens })
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    const plans = await within(nav).findAllByRole('button', { name: /^Turkish/ })
    expect(plans).toHaveLength(2)
    expect(plans[0]).toHaveTextContent('TR')
    expect(plans[0]).toHaveTextContent('A1 · 0%')
    expect(plans[1]).toHaveTextContent('A2 · 62%')
  })

  test('a topic plan shows its stage by name and the topic tile', async () => {
    const base = createFakeApi()
    const api = createFakeApi({
      async getAppState() {
        return { ...(await base.getAppState()), plans: [FAKE_PLAN, { ...FAKE_TOPIC_PLAN, active: false }] }
      },
    })
    renderApp({ api, screens })
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    const go = await within(nav).findByRole('button', { name: /^Backend with Go/ })
    expect(go).toHaveTextContent('Basics · 0%')
    expect(go).not.toHaveTextContent('basics')
    expect(within(go).getByText('GO')).toHaveClass('bg-tile-b')
    expect(within(within(nav).getByRole('button', { name: /^Turkish/ })).getByText('TR')).toHaveClass('bg-tile-a')
  })

  test('clicking a plan makes it active and opens its roadmap', async () => {
    const api = twoPlans()
    const { user } = renderApp({ api, screens })
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    const plans = await within(nav).findAllByRole('button', { name: /^Turkish/ })
    await user.click(plans[1] as HTMLElement)

    expect(await screen.findByTestId('plan')).toBeInTheDocument()
    expect(api.calls.setActivePlan).toEqual([{ id: SECOND.id }])
    await waitFor(() => expect(within(nav).getAllByRole('button', { name: /^Turkish/ })[1]).toHaveAttribute('aria-current', 'page'))
    expect(within(nav).getAllByRole('button', { name: /^Turkish/ })[0]).not.toHaveAttribute('aria-current')
  })

  test('switching plans drops every kept clip url: the next clip may be in the other plan’s Guru’s voice', async () => {
    const api = twoPlans()
    let client: QueryClient | undefined
    const Probe = () => {
      client = useQueryClient()
      return <Marker id="today" />
    }
    const kept = () => {
      if (!client) throw new Error('the probe has not rendered')
      return client
    }
    const { user } = renderApp({ api, screens: { ...screens, today: Probe } })
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    kept().setQueryData(['speak', 'tr', 'Merhaba'], { url: 'blob:ahmet' })
    await user.click((await within(nav).findAllByRole('button', { name: /^Turkish/ }))[1] as HTMLElement)
    await screen.findByTestId('plan')
    expect(kept().getQueryData(['speak', 'tr', 'Merhaba'])).toBeUndefined()
  })

  test('plan names follow the interface language', async () => {
    const { user } = renderApp({ screens })
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    await within(nav).findByRole('button', { name: /^Turkish/ })
    await user.click(screen.getByRole('radio', { name: 'العربية' }))
    expect(await within(nav).findByRole('button', { name: /^التركية/ })).toBeInTheDocument()
  })

  test('Watch sits between Learning and Library, is current while open and is in the ⌘K palette', async () => {
    const { user } = renderApp({ screens: { ...screens, watch: () => <Marker id="watch" /> } })
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    const [learning, watch, library] = ['Learning', 'Watch', 'Library'].map((name) => within(nav).getByRole('button', { name }))
    expect(learning?.compareDocumentPosition(watch as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(watch?.compareDocumentPosition(library as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)

    await user.click(watch as HTMLElement)
    expect(await screen.findByTestId('watch')).toBeInTheDocument()
    expect(within(nav).getByRole('button', { name: 'Watch' })).toHaveAttribute('aria-current', 'page')

    await user.keyboard('{Meta>}k{/Meta}')
    const palette = await screen.findByRole('dialog', { name: 'Command palette' })
    expect(within(palette).getByRole('option', { name: 'Watch' })).toBeInTheDocument()
  })

  test('Gurus stays current on a Guru’s profile', async () => {
    const Gallery = () => {
      const { openGuru } = useNav()
      return <button type="button" onClick={() => openGuru('ahmet')}>Open Ahmet</button>
    }
    const { user } = renderApp({ screens: { ...screens, gurus: Gallery, guru: () => <Marker id="guru" /> } })
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    await user.click(within(nav).getByRole('button', { name: 'Gurus' }))
    await user.click(await screen.findByRole('button', { name: 'Open Ahmet' }))
    expect(await screen.findByTestId('guru')).toBeInTheDocument()
    expect(within(nav).getByRole('button', { name: 'Gurus' })).toHaveAttribute('aria-current', 'page')
  })

  test('Today shows the cards due on today’s plans, from getToday', async () => {
    const base = createFakeApi()
    const api = createFakeApi({
      startSession: async () => {
        throw new Error('the badge never composes a session')
      },
      async getToday() {
        return { ...(await base.getToday()), due: 3 }
      },
    })
    renderApp({ api, screens })
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    expect(await within(nav).findByRole('button', { name: 'Today, 3 cards due' })).toHaveTextContent('3')
    expect(api.calls.startSession).toEqual([])
  })

  test('no badge when nothing is due today', async () => {
    const api = createFakeApi()
    renderApp({ api, screens })
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    await waitFor(() => expect(api.calls.getToday.length).toBeGreaterThan(0))
    expect(within(nav).getByRole('button', { name: 'Today' })).toHaveTextContent(/^Today$/)
  })

  test('each plan row shows its days compactly under its name, read out as day names', async () => {
    const base = createFakeApi()
    const api = createFakeApi({
      async getAppState() {
        return {
          ...(await base.getAppState()),
          plans: [
            { ...FAKE_PLAN, days: 0b0011111 },
            { ...SECOND, days: 0b1100000 },
            { ...SECOND, id: '00000000-0000-4000-8000-0000000000f7', days: 0b1111111 },
            { ...SECOND, id: '00000000-0000-4000-8000-0000000000f8', days: 0b0010101 },
          ],
        }
      },
    })
    renderApp({ api, screens })
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    const [weekdays, weekend, every, scattered] = await within(nav).findAllByRole('button', { name: /^Turkish/ })
    expect(weekdays?.querySelector('bdi')?.textContent).toBe('Mon\u2013Fri')
    expect(weekdays).toHaveAccessibleName(/Mon, Tue, Wed, Thu, Fri/)
    expect(weekend?.querySelector('bdi')?.textContent).toBe('Sat, Sun')
    expect(weekend).toHaveAccessibleName(/Sat, Sun/)
    expect(every?.querySelector('bdi')?.textContent).toBe('Every day')
    expect(scattered?.querySelector('bdi')?.textContent).toBe(['M', 'W', 'F'].join('\u200c'))
    expect(scattered).toHaveAccessibleName(/Mon, Wed, Fri/)
  })

  test('the language switch sits in the sidebar footer and flips direction', async () => {
    const { user } = renderApp({ screens })
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    await user.click(within(nav).getByRole('radio', { name: 'العربية' }))
    expect(document.documentElement.dir).toBe('rtl')
    expect(within(nav).getByRole('button', { name: 'الإعدادات' })).toBeInTheDocument()
  })

  describe('plan actions', () => {
    async function menuOf(user: UserEvent, nav: HTMLElement, index = 0) {
      const triggers = await within(nav).findAllByRole('button', { name: 'Actions for Turkish' })
      await user.click(triggers[index] as HTMLElement)
      return screen.findByRole('menu', { name: 'Actions for Turkish' })
    }

    test('the menu offers rename, edit, archive and delete', async () => {
      const { user } = renderApp({ screens })
      const nav = await screen.findByRole('navigation', { name: 'Main' })
      const menu = await menuOf(user, nav)
      expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Rename', 'Edit plan', 'Archive', 'Delete'])
    })

    test('rename happens in place: Enter saves, Escape cancels', async () => {
      const { user, api } = renderApp({ screens })
      const nav = await screen.findByRole('navigation', { name: 'Main' })

      await user.click(within(await menuOf(user, nav)).getByRole('menuitem', { name: 'Rename' }))
      const input = within(nav).getByRole('textbox', { name: 'Plan name' })
      expect(input).toHaveFocus()
      expect(input).toHaveValue('Turkish')
      await user.clear(input)
      await user.type(input, 'Trip to Izmir{Escape}')
      expect(within(nav).queryByRole('textbox')).not.toBeInTheDocument()
      expect(api.calls.updatePlan).toEqual([])
      expect(within(nav).getByRole('button', { name: /^Turkish/ })).toBeInTheDocument()

      await user.click(within(await menuOf(user, nav)).getByRole('menuitem', { name: 'Rename' }))
      const again = within(nav).getByRole('textbox', { name: 'Plan name' })
      await user.clear(again)
      await user.type(again, 'Trip to Izmir{Enter}')
      expect(api.calls.updatePlan).toEqual([{ id: FAKE_PLAN.id, name: 'Trip to Izmir' }])
      expect(await within(nav).findByRole('button', { name: /^Trip to Izmir/ })).toBeInTheDocument()
    })

    test('the menu is keyboard reachable: Shift+F10 on a row, arrows move, Escape returns focus', async () => {
      const { user } = renderApp({ screens })
      const nav = await screen.findByRole('navigation', { name: 'Main' })
      const row = await within(nav).findByRole('button', { name: /^Turkish/ })
      row.focus()
      await user.keyboard('{Shift>}{F10}{/Shift}')
      const menu = await screen.findByRole('menu', { name: 'Actions for Turkish' })
      expect(within(menu).getByRole('menuitem', { name: 'Rename' })).toHaveFocus()
      await user.keyboard('{ArrowDown}')
      expect(within(menu).getByRole('menuitem', { name: 'Edit plan' })).toHaveFocus()
      await user.keyboard('{ArrowUp}{ArrowUp}')
      expect(within(menu).getByRole('menuitem', { name: 'Delete' })).toHaveFocus()
      await user.keyboard('{Escape}')
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      expect(within(nav).getByRole('button', { name: 'Actions for Turkish' })).toHaveFocus()
    })

    test('right-click on a row opens its menu', async () => {
      const { user } = renderApp({ screens })
      const nav = await screen.findByRole('navigation', { name: 'Main' })
      await user.pointer({ keys: '[MouseRight]', target: await within(nav).findByRole('button', { name: /^Turkish/ }) })
      expect(await screen.findByRole('menu', { name: 'Actions for Turkish' })).toBeInTheDocument()
    })

    test('a new plan goes last and keeps the one in progress; deleting that one leaves the new one, active', async () => {
      const { user, api } = renderApp({ screens })
      const nav = await screen.findByRole('navigation', { name: 'Main' })
      const made = await api.createPlan({ language: 'tr', explanationLocale: 'en', nativeLanguage: 'ar', targetLevel: 'B1', minutesPerDay: 20, start: { mode: 'new' } })
      await user.click(within(nav).getByRole('button', { name: 'Settings' }))
      await waitFor(() => expect(within(nav).getAllByRole('button', { name: /^Turkish/ })).toHaveLength(2))
      expect((await api.getAppState()).activePlanId).toBe(FAKE_PLAN.id)
      expect((await api.listPlans()).map((p) => p.id)).toEqual([FAKE_PLAN.id, made.plan.id])

      await user.click(within(await menuOf(user, nav, 0)).getByRole('menuitem', { name: 'Delete' }))
      const dialog = await screen.findByRole('dialog', { name: 'Delete “Turkish”?' })
      await user.click(within(dialog).getByRole('button', { name: 'Delete plan' }))

      expect(api.calls.deletePlan).toEqual([{ id: FAKE_PLAN.id }])
      await waitFor(() => expect(within(nav).getAllByRole('button', { name: /^Turkish/ })).toHaveLength(1))
      expect((await api.getAppState()).activePlanId).toBe(made.plan.id)
    })

    test('Move up and Move down swap a plan with its neighbour, hidden at the ends', async () => {
      const { user, api } = renderApp({ api: createFakeApi({}, { plans: [FAKE_PLAN, { ...FAKE_TOPIC_PLAN, active: false }] }), screens })
      const nav = await screen.findByRole('navigation', { name: 'Main' })
      await user.click(await within(nav).findByRole('button', { name: 'Actions for Turkish' }))
      let menu = await screen.findByRole('menu', { name: 'Actions for Turkish' })
      expect(within(menu).queryByRole('menuitem', { name: 'Move up' })).not.toBeInTheDocument()
      await user.click(within(menu).getByRole('menuitem', { name: 'Move down' }))
      expect(api.calls.movePlan).toEqual([{ id: FAKE_PLAN.id, direction: 'down' }])
      await waitFor(() => expect(within(nav).getAllByRole('button', { name: /^(Turkish|Backend with Go)/ }).map((b) => b.textContent?.slice(2, 9))).toEqual(['Backend', 'Turkish']))

      await user.click(within(nav).getByRole('button', { name: 'Actions for Turkish' }))
      menu = await screen.findByRole('menu', { name: 'Actions for Turkish' })
      expect(within(menu).queryByRole('menuitem', { name: 'Move down' })).not.toBeInTheDocument()
      await user.click(within(menu).getByRole('menuitem', { name: 'Move up' }))
      expect(api.calls.movePlan).toEqual([{ id: FAKE_PLAN.id, direction: 'down' }, { id: FAKE_PLAN.id, direction: 'up' }])
    })

    test('the phone has no Move up or Move down', async () => {
      const { user } = renderApp({ api: createFakeApi({}, { plans: [FAKE_PLAN, { ...FAKE_TOPIC_PLAN, active: false }] }), screens, surface: 'phone' })
      const nav = await screen.findByRole('navigation', { name: 'Main' })
      await user.click(await within(nav).findByRole('button', { name: 'Actions for Turkish' }))
      const menu = await screen.findByRole('menu', { name: 'Actions for Turkish' })
      expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Rename', 'Edit plan', 'Archive', 'Delete'])
    })

    test('deleting the last plan from its roadmap shows Create your first plan', async () => {
      const { user } = renderApp({ screens: { plan: screens.plan } })
      const nav = await screen.findByRole('navigation', { name: 'Main' })
      await user.click(await within(nav).findByRole('button', { name: /^Turkish/ }))
      expect(await screen.findByTestId('plan')).toBeInTheDocument()
      await user.click(within(await menuOf(user, nav)).getByRole('menuitem', { name: 'Delete' }))
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete plan' }))
      expect(await within(screen.getByRole('main')).findByRole('heading', { name: 'Create your first plan' })).toBeInTheDocument()
      expect(within(nav).queryByRole('button', { name: /^Turkish/ })).not.toBeInTheDocument()
    })
  })
})
