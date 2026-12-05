import { screen, within } from '@testing-library/react'
import type { AppEvent, AllemniApi } from '@allemni/contract'
import { describe, expect, test } from 'vitest'
import { createFakeApi } from '../test/fakeApi'
import { renderApp } from '../test/renderApp'

async function openSettings(surface: 'desktop' | 'phone') {
  const rendered = renderApp({ surface })
  const nav = await screen.findByRole('navigation')
  await rendered.user.click(within(nav).getByRole('button', { name: 'Settings' }))
  await screen.findByRole('heading', { level: 1, name: 'Settings' })
  return rendered
}

describe('surface', () => {
  test('the phone has no AI for Gurus settings; the desktop does', async () => {
    const phone = await openSettings('phone')
    const pages = screen.getByRole('list', { name: 'Settings pages' })
    expect(within(pages).queryByRole('button', { name: 'AI for Gurus' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('API key')).not.toBeInTheDocument()
    await phone.user.click(within(pages).getByRole('button', { name: 'Language' }))
    expect(screen.getByRole('region', { name: 'Language' })).toBeInTheDocument()
    phone.unmount()

    const desktop = await openSettings('desktop')
    await desktop.user.click(within(screen.getByRole('list', { name: 'Settings pages' })).getByRole('button', { name: 'AI for Gurus' }))
    expect(await screen.findByRole('region', { name: 'AI for Gurus' })).toBeInTheDocument()
    history.replaceState(null, '', location.pathname)
  })

  test('a phone that cannot reach the Mac says so and retries', async () => {
    let reachable = false
    const base = createFakeApi()
    const api = createFakeApi({
      getAppState: () => (reachable ? base.getAppState() : Promise.reject(new TypeError('Load failed'))),
    })
    const { user } = renderApp({ api, surface: 'phone' })

    expect(await screen.findByRole('heading', { name: 'Your Mac is unreachable' }, { timeout: 3000 })).toBeInTheDocument()
    reachable = true
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('navigation')).toBeInTheDocument()
  })

  test('a data.changed event from the other device reloads the app state', async () => {
    const listeners = new Set<(e: AppEvent) => void>()
    const api = Object.assign(createFakeApi(), {
      onEvent(listener: (e: AppEvent) => void) {
        listeners.add(listener)
        return () => void listeners.delete(listener)
      },
    }) satisfies AllemniApi
    renderApp({ api, surface: 'phone' })
    await screen.findByRole('navigation')
    const before = api.calls.getAppState.length

    for (const listener of listeners) listener({ type: 'data.changed', scope: 'progress' })
    await expect.poll(() => api.calls.getAppState.length).toBeGreaterThan(before)
  })

  test('a review on the other device refreshes Today', async () => {
    const listeners = new Set<(e: AppEvent) => void>()
    const api = Object.assign(createFakeApi(), {
      onEvent(listener: (e: AppEvent) => void) {
        listeners.add(listener)
        return () => void listeners.delete(listener)
      },
    }) satisfies AllemniApi
    renderApp({ api, surface: 'desktop' })
    await screen.findByRole('button', { name: 'Start session' })
    const before = api.calls.getToday.length

    for (const listener of listeners) listener({ type: 'data.changed', scope: 'progress' })
    await expect.poll(() => api.calls.getToday.length).toBeGreaterThan(before)
  })
})
