import { useQueryClient } from '@tanstack/react-query'
import { screen, waitFor } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { useTranslations } from 'use-intl'
import { afterEach, describe, expect, test } from 'vitest'
import { useApi } from './ApiProvider'
import { useNav } from './useAppState'
import { createFakeApi } from '../test/fakeApi'
import { renderApp } from '../test/renderApp'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

const Onboarding = () => <p data-testid="onboarding" />
const Home = () => <p data-testid="home" />

describe('LanguageSwitch', () => {
  test('language switch is visible on onboarding and on home', async () => {
    function FinishOnboarding() {
      const api = useApi()
      const queryClient = useQueryClient()
      const { go } = useNav()
      async function finish() {
        await api.completeOnboarding({
          displayName: 'Mahmoud',
          locale: 'en',
          timeZone: 'Europe/Istanbul',
          targetLevel: 'A2',
          deadline: null,
          minutesPerDay: 20,
        })
        // Onboarding stays open until it navigates away, as the real screen does.
        go('today')
        await queryClient.invalidateQueries({ queryKey: ['appState'] })
      }
      return <button onClick={finish}>finish</button>
    }
    const { user } = renderApp({ api: createFakeApi({}, { user: null }), screens: { onboarding: FinishOnboarding, today: Home } })
    await screen.findByRole('button', { name: 'finish' })
    expect(screen.getByRole('radiogroup', { name: 'Language' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'العربية' })).toHaveAttribute('lang', 'ar')

    await user.click(screen.getByRole('button', { name: 'finish' }))
    expect(await screen.findByTestId('home')).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Language' })).toBeInTheDocument()
  })

  test('on first run, switching changes direction without calling the api', async () => {
    const api = createFakeApi({}, { user: null })
    const { user } = renderApp({ api, screens: { onboarding: Onboarding } })
    await screen.findByTestId('onboarding')
    await user.click(screen.getByRole('radio', { name: 'العربية' }))
    expect(document.documentElement.dir).toBe('rtl')
    expect(api.calls.setLocale).toHaveLength(0)
  })

  test("clicking العربية sets html dir=rtl, lang=ar and calls setLocale({locale:'ar',scope:'both'}) once", async () => {
    const { api, user } = renderApp({ screens: { today: Home } })
    await screen.findByTestId('home')
    expect(document.documentElement.dir).toBe('ltr')

    await user.click(screen.getByRole('radio', { name: 'العربية' }))
    expect(document.documentElement.dir).toBe('rtl')
    expect(document.documentElement.lang).toBe('ar')
    await waitFor(() => expect(api.calls.setLocale).toEqual([{ locale: 'ar', scope: 'both' }]))
    expect(screen.getByRole('radio', { name: 'العربية' })).toHaveAttribute('aria-checked', 'true')
    expect(document.documentElement.dir).toBe('rtl')
  })

  test('language switch does not remount the current screen', async () => {
    let mounts = 0
    function Counter() {
      const t = useTranslations('common')
      const [count, setCount] = useState(0)
      useEffect(() => {
        mounts++
      }, [])
      return (
        <>
          <span data-testid="label">{t('nav.today')}</span>
          <button onClick={() => setCount((c) => c + 3)}>+3</button>
          <span data-testid="count">{count}</span>
        </>
      )
    }
    const { user } = renderApp({ screens: { today: Counter } })
    await user.click(await screen.findByRole('button', { name: '+3' }))
    expect(screen.getByTestId('count')).toHaveTextContent('3')

    await user.click(screen.getByRole('radio', { name: 'العربية' }))
    expect(screen.getByTestId('label')).toHaveTextContent('اليوم')
    expect(screen.getByTestId('count')).toHaveTextContent('3')
    expect(mounts).toBe(1)
  })

  test('setLocale failure reverts dir to ltr and shows an error message', async () => {
    let reject: (e: Error) => void = () => {}
    const api = createFakeApi({
      setLocale: () =>
        new Promise((_, r) => {
          reject = r
        }),
    })
    const { user } = renderApp({ api, screens: { today: Home } })
    await screen.findByTestId('home')

    await user.click(screen.getByRole('radio', { name: 'العربية' }))
    expect(document.documentElement.dir).toBe('rtl')

    reject(new Error('disk full'))
    await waitFor(() => expect(document.documentElement.dir).toBe('ltr'))
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn’t change the language. Try again.")
    expect(screen.getByRole('radio', { name: 'English' })).toHaveAttribute('aria-checked', 'true')

    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
  })
})
