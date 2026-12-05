import { screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { useNav } from './useAppState'
import { createFakeApi } from '../test/fakeApi'
import { renderApp } from '../test/renderApp'

function Marker({ id }: { id: string }) {
  return <p data-testid={id} />
}
const screens = {
  onboarding: () => <Marker id="onboarding" />,
  today: () => <Marker id="today" />,
  learning: () => <Marker id="learning" />,
  progress: () => <Marker id="progress" />,
}

describe('App shell', () => {
  test('shows onboarding when user is null and hides nav', async () => {
    renderApp({ api: createFakeApi({}, { user: null }), screens })
    expect(await screen.findByTestId('onboarding')).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(screen.queryByTestId('today')).not.toBeInTheDocument()
  })

  test('shows Today and the sidebar when user exists', async () => {
    renderApp({ screens })
    expect(await screen.findByTestId('today')).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    for (const name of [/^Today/, 'Learning', 'Library', 'Talk', 'Progress', 'Settings', 'New plan']) {
      expect(within(nav).getByRole('button', { name })).toBeInTheDocument()
    }
  })

  test('nav marks current screen with aria-current', async () => {
    const { user } = renderApp({ screens })
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('button', { name: /^Today/ })).toHaveAttribute('aria-current', 'page')

    await user.click(within(nav).getByRole('button', { name: 'Learning' }))
    expect(await screen.findByTestId('learning')).toBeInTheDocument()
    expect(within(nav).getByRole('button', { name: 'Learning' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('button', { name: /^Today/ })).not.toHaveAttribute('aria-current')
  })

  test('the topbar breadcrumb names the current section', async () => {
    const { user } = renderApp({ screens })
    await screen.findByTestId('today')
    const banner = screen.getByRole('banner')
    expect(within(banner).getByText('Today')).toBeInTheDocument()
    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: 'Progress' }))
    expect(within(banner).getByText('Progress')).toBeInTheDocument()
    expect(document.title).toBe('Progress · Allemni')
  })

  test('session hides the sidebar and offers Leave session back to Today', async () => {
    function StartSession() {
      const { go } = useNav()
      return <button onClick={() => go('session')}>start</button>
    }
    const { user } = renderApp({ screens: { today: StartSession, session: () => <Marker id="session" /> } })
    await user.click(await screen.findByRole('button', { name: 'start' }))
    expect(await screen.findByTestId('session')).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Leave session' }))
    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument()
  })

  test('getAppState failure shows an error with a working retry', async () => {
    let fail = true
    const base = createFakeApi()
    const api = createFakeApi({
      getAppState: () => (fail ? Promise.reject(new Error('down')) : base.getAppState()),
    })
    const { user } = renderApp({ api, screens })
    const retry = await screen.findByRole('button', { name: 'Try again' }, { timeout: 3000 })
    fail = false
    await user.click(retry)
    expect(await screen.findByTestId('today')).toBeInTheDocument()
  })

  test('keyboard: Tab reaches the main nav from the top of the page within 3 stops', async () => {
    const { user } = renderApp({ screens })
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    let stops = 0
    while (!nav.contains(document.activeElement) && stops < 3) {
      await user.tab()
      stops++
    }
    expect(nav).toContainElement(document.activeElement as HTMLElement)
  })
})
