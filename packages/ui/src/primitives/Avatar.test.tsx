import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Avatar } from './Avatar'

test('decorative by default: hidden from assistive tech, the letter on its tile color', () => {
  const { container } = render(<Avatar face="A" color="a" size="lg" />)
  const avatar = container.firstElementChild
  expect(avatar).toHaveAttribute('aria-hidden', 'true')
  expect(avatar).toHaveTextContent('A')
  expect(avatar).toHaveClass('bg-tile-a', 'text-tile-a-ink', 'size-16', 'rounded-avatar-lg', 'font-semibold')
})

test('with a label it is an image named by it', () => {
  render(<Avatar face="ن" color="d" size="sm" label="Nermin Teyze" />)
  const avatar = screen.getByRole('img', { name: 'Nermin Teyze' })
  expect(avatar).toHaveClass('bg-tile-d', 'size-5.5', 'rounded-avatar-sm')
  expect(avatar).not.toHaveAttribute('aria-hidden')
})

test('each size has its own box and radius', () => {
  const { container } = render(
    <>
      <Avatar face="A" color="a" size="md" />
      <Avatar face="A" color="a" size="xl" />
    </>,
  )
  const [md, xl] = [...container.children]
  expect(md).toHaveClass('size-8', 'rounded-avatar-md')
  expect(xl).toHaveClass('size-22', 'rounded-avatar-xl')
})
