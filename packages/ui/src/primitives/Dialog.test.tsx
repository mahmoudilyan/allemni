import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, expect, test } from 'vitest'
import { LocaleProvider } from '../i18n/LocaleProvider'
import { Dialog } from './Dialog'

afterEach(cleanup)

function Harness() {
  const [open, setOpen] = useState(false)
  return (
    <LocaleProvider locale="en">
      <button type="button" onClick={() => setOpen(true)}>
        open
      </button>
      {open ? (
        <Dialog title="New plan" onClose={() => setOpen(false)} footer={<button type="button">create</button>}>
          <input aria-label="name" />
        </Dialog>
      ) : null}
    </LocaleProvider>
  )
}

async function openDialog() {
  const user = userEvent.setup()
  render(<Harness />)
  await user.click(screen.getByRole('button', { name: 'open' }))
  return user
}

test('is a modal dialog named by its title, with focus moved inside', async () => {
  await openDialog()
  const dialog = screen.getByRole('dialog', { name: 'New plan' })
  expect(dialog).toHaveAttribute('aria-modal', 'true')
  expect(dialog).toContainElement(document.activeElement as HTMLElement)
})

test('Tab and Shift+Tab stay inside the dialog', async () => {
  const user = await openDialog()
  const dialog = screen.getByRole('dialog')
  const close = screen.getByRole('button', { name: 'Close' })
  const create = screen.getByRole('button', { name: 'create' })

  create.focus()
  await user.tab()
  expect(close).toHaveFocus()

  await user.tab({ shift: true })
  expect(create).toHaveFocus()

  for (let i = 0; i < 5; i++) {
    await user.tab()
    expect(dialog).toContainElement(document.activeElement as HTMLElement)
  }
})

test('Escape closes and focus returns to the opener', async () => {
  const user = await openDialog()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'open' })).toHaveFocus()
})

test('clicking the scrim closes; clicking inside does not', async () => {
  const user = await openDialog()
  await user.click(screen.getByRole('textbox', { name: 'name' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()

  const scrim = screen.getByRole('dialog').parentElement
  if (!scrim) throw new Error('dialog has no scrim')
  await user.click(scrim)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'open' })).toHaveFocus()
})

test('the close button closes', async () => {
  const user = await openDialog()
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
