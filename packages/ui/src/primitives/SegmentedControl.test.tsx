import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, expect, test } from 'vitest'
import { SegmentedControl } from './SegmentedControl'

afterEach(cleanup)

type Pace = 'light' | 'steady' | 'intense'

function Harness({ initial = 'light' }: { initial?: Pace }) {
  const [value, setValue] = useState<Pace>(initial)
  return (
    <SegmentedControl
      label="pace"
      value={value}
      onChange={setValue}
      options={[
        { value: 'light', label: 'light' },
        { value: 'steady', label: 'steady' },
        { value: 'intense', label: 'intense' },
      ]}
    />
  )
}

test('ArrowRight moves to next option in ltr', async () => {
  const user = userEvent.setup()
  render(
    <div dir="ltr">
      <Harness />
    </div>,
  )
  screen.getByRole('radio', { name: 'light' }).focus()
  await user.keyboard('{ArrowRight}')
  const steady = screen.getByRole('radio', { name: 'steady' })
  expect(steady).toHaveAttribute('aria-checked', 'true')
  expect(steady).toHaveFocus()
})

test('ArrowLeft moves to next option when an ancestor has dir="rtl"', async () => {
  const user = userEvent.setup()
  render(
    <div dir="rtl">
      <section>
        <Harness />
      </section>
    </div>,
  )
  screen.getByRole('radio', { name: 'light' }).focus()
  await user.keyboard('{ArrowLeft}')
  const steady = screen.getByRole('radio', { name: 'steady' })
  expect(steady).toHaveAttribute('aria-checked', 'true')
  expect(steady).toHaveFocus()
})

test('selected option has aria-checked=true and tabIndex 0, others -1', () => {
  render(<Harness initial="steady" />)
  expect(screen.getByRole('radiogroup', { name: 'pace' })).toBeInTheDocument()
  const radios = screen.getAllByRole('radio')
  expect(radios.map((r) => [r.getAttribute('aria-checked'), r.tabIndex])).toEqual([
    ['false', -1],
    ['true', 0],
    ['false', -1],
  ])
})
