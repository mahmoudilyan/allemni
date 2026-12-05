import { screen, within } from '@testing-library/react'
import { maskOf } from '@allemni/core'
import { useState } from 'react'
import { describe, expect, test, vi } from 'vitest'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { DayPicker } from './DayPicker'

const seen = vi.fn<(days: number) => void>()

function Picker({ start = 0b0011111, readOnly = false }: { start?: number; readOnly?: boolean }) {
  const [days, setDays] = useState(start)
  return (
    <DayPicker
      value={days}
      label="Days for this plan"
      readOnly={readOnly}
      onChange={(next) => {
        seen(next)
        setDays(next)
      }}
    />
  )
}

const open = (screen: () => React.ReactNode, user = FAKE_USER) => renderApp({ api: createFakeApi({}, { user }), screens: { today: screen } })

describe('DayPicker', () => {
  test('seven toggle buttons in week order; a press turns a day on or off', async () => {
    seen.mockClear()
    const { user } = open(() => <Picker />)
    const group = await screen.findByRole('group', { name: 'Days for this plan' })
    const days = within(group).getAllByRole('button')
    expect(days.map((d) => d.textContent)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    expect(days.map((d) => d.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true', 'true', 'true', 'false', 'false'])
    await user.click(within(group).getByRole('button', { name: 'Sat' }))
    expect(seen).toHaveBeenLastCalledWith(maskOf([0, 1, 2, 3, 4, 5]))
    expect(within(group).getByRole('button', { name: 'Sat' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(group).getByRole('button', { name: 'Mon' }))
    expect(seen).toHaveBeenLastCalledWith(maskOf([1, 2, 3, 4, 5]))
  })

  test('the last day stays on and says why', async () => {
    seen.mockClear()
    const { user } = open(() => <Picker start={maskOf([2])} />)
    const group = await screen.findByRole('group', { name: 'Days for this plan' })
    const wed = within(group).getByRole('button', { name: 'Wed' })
    expect(wed).toHaveAccessibleDescription('A plan needs at least one day.')
    await user.click(wed)
    expect(seen).not.toHaveBeenCalled()
    expect(wed).toHaveAttribute('aria-pressed', 'true')
    expect(within(group).getByRole('button', { name: 'Thu' })).not.toHaveAccessibleDescription()
  })

  test('the week start orders the days', async () => {
    open(() => <Picker />, { ...FAKE_USER, weekStart: 'sat', weekStartSetting: 'sat' })
    const group = await screen.findByRole('group', { name: 'Days for this plan' })
    expect(within(group).getAllByRole('button').map((d) => d.textContent)).toEqual(['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
  })

  test('read-only: plain chips, no buttons, the days still readable', async () => {
    open(() => <Picker readOnly />)
    const group = await screen.findByRole('group', { name: 'Days for this plan' })
    expect(within(group).queryAllByRole('button')).toEqual([])
    expect(group).toHaveTextContent(/^MonTueWedThuFriSatSun/)
    expect(group).toHaveTextContent(/Mon, Tue, Wed, Thu, Fri$/)
    expect(within(group).getByText('Mon')).toHaveAttribute('data-on', 'true')
    expect(within(group).getByText('Sat')).toHaveAttribute('data-on', 'false')
  })
})
