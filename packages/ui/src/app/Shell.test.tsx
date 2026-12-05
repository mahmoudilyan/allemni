import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { renderApp } from '../test/renderApp'

const Marker = ({ id }: { id: string }) => <p data-testid={id} />
const screens = { today: () => <Marker id="today" />, learning: () => <Marker id="learning" /> }

// Phone width. jsdom applies no CSS, so these check the drawer's state, focus and keyboard behaviour.
beforeEach(() => {
  window.innerWidth = 390
})
afterEach(() => {
  window.innerWidth = 1024
})

describe('Mobile drawer', () => {
  test('the menu button opens the drawer and moves focus into it', async () => {
    const { user } = renderApp({ screens })
    await screen.findByTestId('today')
    const menu = screen.getByRole('button', { name: 'Menu' })
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(menu).toHaveAttribute('aria-controls', nav.id)

    await user.click(menu)
    expect(menu).toHaveAttribute('aria-expanded', 'true')
    expect(nav).toContainElement(document.activeElement as HTMLElement)
  })

  test('navigating closes the drawer', async () => {
    const { user } = renderApp({ screens })
    await screen.findByTestId('today')
    const menu = screen.getByRole('button', { name: 'Menu' })
    await user.click(menu)
    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: 'Learning' }))
    expect(await screen.findByTestId('learning')).toBeInTheDocument()
    expect(menu).toHaveAttribute('aria-expanded', 'false')
  })

  test('Escape closes the drawer and returns focus to the menu button', async () => {
    const { user } = renderApp({ screens })
    await screen.findByTestId('today')
    const menu = screen.getByRole('button', { name: 'Menu' })
    await user.click(menu)
    await user.keyboard('{Escape}')
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    expect(menu).toHaveFocus()
  })

  test('while open, the page behind it is inert', async () => {
    const { user } = renderApp({ screens })
    await screen.findByTestId('today')
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    expect(screen.getByRole('main', { hidden: true }).closest('[inert]')).not.toBeNull()
  })
})
