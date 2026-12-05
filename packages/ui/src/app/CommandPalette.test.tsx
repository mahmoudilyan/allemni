import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { renderApp } from '../test/renderApp'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

const Marker = ({ id }: { id: string }) => <p data-testid={id} />
const screens = {
  today: () => <Marker id="today" />,
  session: () => <Marker id="session" />,
  settings: () => <Marker id="settings" />,
}

describe('Command palette', () => {
  test('⌘K opens it; typing "rev" and Enter starts the session', async () => {
    const { user } = renderApp({ screens })
    await screen.findByTestId('today')
    await user.keyboard('{Meta>}k{/Meta}')
    const palette = await screen.findByRole('dialog', { name: 'Command palette' })
    const input = within(palette).getByRole('combobox')
    expect(input).toHaveFocus()

    await user.type(input, 'rev')
    expect(within(palette).getAllByRole('option')[0]).toHaveTextContent('Start session')
    await user.keyboard('{Enter}')
    expect(await screen.findByTestId('session')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('Ctrl+K opens it; arrow keys move the active option and Enter runs it', async () => {
    const { user } = renderApp({ screens })
    await screen.findByTestId('today')
    await user.keyboard('{Control>}k{/Control}')
    const palette = await screen.findByRole('dialog', { name: 'Command palette' })
    const input = within(palette).getByRole('combobox')
    await user.type(input, 'set')
    const options = within(palette).getAllByRole('option')
    expect(options[0]).toHaveAttribute('aria-selected', 'true')
    expect(input).toHaveAttribute('aria-activedescendant', options[0]?.id)

    await user.keyboard('{ArrowUp}')
    expect(options.at(-1)).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{ArrowDown}')
    expect(options[0]).toHaveAttribute('aria-selected', 'true')
    expect(options[0]).toHaveTextContent('Settings')
    await user.keyboard('{Enter}')
    expect(await screen.findByTestId('settings')).toBeInTheDocument()
  })

  test('Escape closes it and returns focus to where it was opened from', async () => {
    const { user } = renderApp({ screens })
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    const search = within(nav).getByRole('button', { name: /^Search/ })
    await user.click(search)
    expect(await screen.findByRole('dialog', { name: 'Command palette' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(search).toHaveFocus()
  })

  test('says so when nothing matches', async () => {
    const { user } = renderApp({ screens })
    await screen.findByTestId('today')
    await user.keyboard('{Meta>}k{/Meta}')
    const palette = await screen.findByRole('dialog', { name: 'Command palette' })
    await user.type(within(palette).getByRole('combobox'), 'zzzz')
    expect(within(palette).queryAllByRole('option')).toHaveLength(0)
    expect(within(palette).getByText('No matches')).toBeInTheDocument()
  })

  test('switches the interface language', async () => {
    const { user } = renderApp({ screens })
    await screen.findByTestId('today')
    await user.keyboard('{Meta>}k{/Meta}')
    const palette = await screen.findByRole('dialog', { name: 'Command palette' })
    await user.type(within(palette).getByRole('combobox'), 'العربية')
    await user.keyboard('{Enter}')
    expect(document.documentElement.dir).toBe('rtl')
  })
})
