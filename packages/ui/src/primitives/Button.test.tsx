import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Button } from './Button'

test('pending button is disabled and aria-busy', () => {
  render(
    <Button variant="primary" pending>
      save
    </Button>,
  )
  const button = screen.getByRole('button', { name: 'save' })
  expect(button).toBeDisabled()
  expect(button).toHaveAttribute('aria-busy', 'true')
})
