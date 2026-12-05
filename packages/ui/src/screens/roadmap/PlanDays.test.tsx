import { screen, waitFor, within } from '@testing-library/react'
import { maskOf } from '@allemni/core'
import { describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_PLAN } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { Roadmap } from './Roadmap'

const open = (surface: 'desktop' | 'phone' = 'desktop') =>
  renderApp({ api: createFakeApi({}, { plans: [{ ...FAKE_PLAN, days: maskOf([0, 1, 2, 3, 4]) }] }), surface, screens: { today: Roadmap } })

describe('PlanDays', () => {
  test('the plan page has a Days panel beside the Guru; a press saves the days and Today is refetched', async () => {
    const { user, api } = open()
    const panel = await screen.findByRole('region', { name: 'Days' })
    expect(panel).toHaveTextContent('Only these days show it on Today.')
    const guru = screen.getByRole('region', { name: 'Guru' })
    expect(guru.parentElement).toBe(panel.parentElement)
    const today = api.calls.getToday.length
    await user.click(within(panel).getByRole('button', { name: 'Sat' }))
    expect(api.calls.updatePlan).toEqual([{ id: FAKE_PLAN.id, days: maskOf([0, 1, 2, 3, 4, 5]) }])
    await waitFor(() => expect(within(panel).getByRole('button', { name: 'Sat' })).toHaveAttribute('aria-pressed', 'true'))
    await waitFor(() => expect(api.calls.getToday.length).toBeGreaterThan(today))
  })

  test('read-only on the phone', async () => {
    open('phone')
    const panel = await screen.findByRole('region', { name: 'Days' })
    expect(within(panel).queryAllByRole('button')).toEqual([])
    expect(panel).toHaveTextContent('Mon, Tue, Wed, Thu, Fri')
    expect(panel).toHaveTextContent('Change the days on your Mac.')
  })
})
