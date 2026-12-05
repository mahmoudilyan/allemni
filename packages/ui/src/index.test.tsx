import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'

test('renders a smoke element', () => {
  render(<div data-testid="x" />)
  expect(screen.getByTestId('x')).toBeInTheDocument()
})
