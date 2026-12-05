import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, expect, test } from 'vitest'
import { Switch } from './Switch'

afterEach(cleanup)

function Harness() {
  const [on, setOn] = useState(false)
  return <Switch label="Native audio" checked={on} onChange={setOn} />
}

test('Space toggles aria-checked', async () => {
  const user = userEvent.setup()
  render(<Harness />)
  const toggle = screen.getByRole('switch', { name: 'Native audio' })
  expect(toggle).toHaveAttribute('aria-checked', 'false')

  toggle.focus()
  await user.keyboard(' ')
  expect(toggle).toHaveAttribute('aria-checked', 'true')

  await user.keyboard(' ')
  expect(toggle).toHaveAttribute('aria-checked', 'false')
})

test('click toggles', async () => {
  const user = userEvent.setup()
  render(<Harness />)
  await user.click(screen.getByRole('switch'))
  expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true')
})
