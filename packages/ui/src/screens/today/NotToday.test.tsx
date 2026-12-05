import { screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { createFakeApi } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { CARD_A, CARD_C, PLAN_A, PLAN_C } from '../../test/today'
import { NotToday } from './NotToday'

function open() {
  const api = createFakeApi({}, { plans: [PLAN_A, PLAN_C] })
  const plans = [
    { plan: PLAN_C, today: CARD_C },
    { plan: PLAN_A, today: { ...CARD_A, today: false, due: 1, nextDay: { weekday: 0 as const, inDays: 2 } } },
  ]
  return { ...renderApp({ api, screens: { today: () => <NotToday plans={plans} />, session: () => <p data-testid="session" /> } }), api }
}

describe('NotToday', () => {
  test('each plan off today: its days, the cards waiting, and when it is next', async () => {
    open()
    const region = await screen.findByRole('region', { name: 'Not today' })
    const rows = within(region).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Turkish for work')
    expect(rows[0]).toHaveTextContent('Sun · 6 cards waiting')
    expect(within(rows[0] as HTMLElement).getByText('Tomorrow')).toBeInTheDocument()
    expect(rows[1]).toHaveTextContent('Mon, Tue, Wed, Thu, Fri, Sat · 1 card waiting')
    expect(within(rows[1] as HTMLElement).getByText('Mon')).toBeInTheDocument()
    expect(region).toHaveTextContent('Want to do extra? Any plan can be started on any day.')
  })

  test('Start {plan} starts that plan today', async () => {
    const { user, api } = open()
    await user.click(await screen.findByRole('button', { name: 'Start Turkish for work' }))
    expect(await screen.findByTestId('session')).toBeInTheDocument()
    expect(api.calls.setActivePlan).toEqual([{ id: PLAN_C.id }])
  })
})
