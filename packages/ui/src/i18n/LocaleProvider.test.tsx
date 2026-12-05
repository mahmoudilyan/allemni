import { act, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { useFormatter, useTranslations } from 'use-intl'
import { describe, expect, test } from 'vitest'
import { detectInitialLocale, dirFor } from './locale'
import { LocaleProvider } from './LocaleProvider'

describe('locale', () => {
  test('dirFor maps RTL locales to rtl', () => {
    expect(dirFor('ar')).toBe('rtl')
    expect(dirFor('en')).toBe('ltr')
  })

  test('detectInitialLocale matches by primary subtag, else en', () => {
    expect(detectInitialLocale(['ar-SA', 'en'])).toBe('ar')
    expect(detectInitialLocale(['tr-TR'])).toBe('en')
  })
})

describe('LocaleProvider', () => {
  test('LocaleProvider sets html lang and dir and updates them on rerender with a new locale', () => {
    const { rerender } = render(<LocaleProvider locale="en">x</LocaleProvider>)
    expect(document.documentElement.lang).toBe('en')
    expect(document.documentElement.dir).toBe('ltr')

    rerender(<LocaleProvider locale="ar">x</LocaleProvider>)
    expect(document.documentElement.lang).toBe('ar')
    expect(document.documentElement.dir).toBe('rtl')
  })

  test('switching locale keeps child state', () => {
    function Counter() {
      const t = useTranslations('common')
      const [count, setCount] = useState(0)
      return (
        <>
          <span data-testid="label">{t('nav.today')}</span>
          <button onClick={() => setCount((c) => c + 3)}>+</button>
          <span data-testid="count">{count}</span>
        </>
      )
    }
    const child = <Counter />
    const { rerender } = render(<LocaleProvider locale="en">{child}</LocaleProvider>)
    act(() => screen.getByRole('button').click())
    expect(screen.getByTestId('count')).toHaveTextContent('3')
    expect(screen.getByTestId('label')).toHaveTextContent('Today')

    rerender(<LocaleProvider locale="ar">{child}</LocaleProvider>)
    expect(screen.getByTestId('count')).toHaveTextContent('3')
    expect(screen.getByTestId('label')).toHaveTextContent('اليوم')
  })

  test('formats numbers with Western digits in Arabic', () => {
    function N() {
      return <span data-testid="n">{useFormatter().number(12)}</span>
    }
    render(
      <LocaleProvider locale="ar">
        <N />
      </LocaleProvider>,
    )
    expect(screen.getByTestId('n')).toHaveTextContent('12')
  })

  test('ICU plural renders Arabic plural forms', () => {
    function M({ count }: { count: number }) {
      return <span data-testid={`m${count}`}>{useTranslations('common')('minutes', { count })}</span>
    }
    render(
      <LocaleProvider locale="ar">
        <M count={2} />
        <M count={11} />
      </LocaleProvider>,
    )
    expect(screen.getByTestId('m2')).toHaveTextContent('دقيقتان')
    expect(screen.getByTestId('m11')).toHaveTextContent('11 دقيقة')
  })
})
