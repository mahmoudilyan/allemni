import { BLANK_DURATION_MS } from '@allemni/core'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { IntlProvider } from 'use-intl'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { loadMessages } from '../../i18n/messages'
import { BlankBreak } from './BlankBreak'

const renderWithIntl = (ui: ReactNode) =>
  render(
    <IntlProvider locale="en" messages={loadMessages('en')}>
      {ui}
    </IntlProvider>,
  )

describe('BlankBreak', () => {
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  test('ends by itself after the rest, once', () => {
    vi.useFakeTimers()
    const onEnd = vi.fn()
    renderWithIntl(<BlankBreak onEnd={onEnd} />)
    expect(screen.getByRole('dialog', { name: 'Blank break' })).toHaveFocus()

    act(() => vi.advanceTimersByTime(BLANK_DURATION_MS - 1))
    expect(onEnd).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(onEnd).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Skip break' }))
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  test('Escape ends it early', () => {
    const onEnd = vi.fn()
    renderWithIntl(<BlankBreak onEnd={onEnd} />)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onEnd).toHaveBeenCalledTimes(1)
  })
})
