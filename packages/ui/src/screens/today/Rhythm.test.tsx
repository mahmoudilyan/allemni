import { screen, within } from '@testing-library/react'
import type { Weekday } from '@allemni/core'
import { describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { PLAN_A, PLAN_B, PLAN_C } from '../../test/today'
import { Rhythm } from './Rhythm'

const PLANS = [PLAN_A, PLAN_B, PLAN_C]

function open(weekday: Weekday, user = FAKE_USER) {
  const api = createFakeApi({}, { plans: PLANS, user })
  return { ...renderApp({ api, screens: { today: () => <Rhythm plans={PLANS} weekday={weekday} />, plan: () => <p data-testid="plan" /> } }), api }
}

describe('Rhythm', () => {
  test('a table of plans by weekday, Monday first; each cell says on or off', async () => {
    open(5)
    const table = await screen.findByRole('table', { name: 'This week’s rhythm' })
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))).toEqual([
      ['on', 'on', 'on', 'on', 'on', 'on', 'off'],
      ['off', 'on', 'off', 'on', 'off', 'on', 'off'],
      ['off', 'off', 'off', 'off', 'off', 'off', 'on'],
    ])
  })

  test('today’s column is the current date', async () => {
    open(5)
    const table = await screen.findByRole('table')
    const now = within(table).getAllByRole('columnheader').filter((h) => h.getAttribute('aria-current') === 'date')
    expect(now.map((h) => h.textContent)).toEqual(['Sat'])
    expect(now[0]).toHaveClass('text-accent')
  })

  test('with the week starting on Saturday the columns run Sat … Fri', async () => {
    open(2, { ...FAKE_USER, weekStart: 'sat', weekStartSetting: 'sat' })
    const table = await screen.findByRole('table')
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
  })

  test('Arabic names come from Intl', async () => {
    open(5, { ...FAKE_USER, uiLocale: 'ar', weekStart: 'sat' })
    const table = await screen.findByRole('table', { name: 'إيقاع هذا الأسبوع' })
    const short = (iso: string) => new Intl.DateTimeFormat('ar', { weekday: 'short', timeZone: 'UTC' }).format(new Date(iso))
    expect(within(table).getAllByRole('columnheader')[1]).toHaveTextContent(short('2026-11-21T12:00:00Z'))
    expect(within(table).getAllByRole('cell')[0]).toHaveTextContent('نعم')
  })

  test('a row opens its plan; Change days opens the first', async () => {
    const { user, api } = open(5)
    const table = await screen.findByRole('table')
    await user.click(within(table).getByRole('button', { name: 'Backend with Go' }))
    expect(await screen.findByTestId('plan')).toBeInTheDocument()
    expect(api.calls.setActivePlan).toEqual([{ id: PLAN_B.id }])
  })

  test('Change days opens the first plan', async () => {
    const { user, api } = open(5)
    await user.click(await screen.findByRole('button', { name: 'Change days' }))
    expect(await screen.findByTestId('plan')).toBeInTheDocument()
    expect(api.calls.setActivePlan).toEqual([])
  })
})
