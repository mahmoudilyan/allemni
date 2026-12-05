import { cleanup, render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentType } from 'react'
import { onTestFinished } from 'vitest'
import { App } from '../app/App'
import { SCREEN_REGISTRY, type RegisteredScreen } from '../app/nav'
import { QuickChecksContext } from '../screens/session/NewStep'
import type { Surface } from '../app/useAppState'
import { createFakeApi, type FakeApi } from './fakeApi'

// Renders the whole app over a fake api. `screens` swaps registry entries for this test only.
// A new topic's quick guess and recall check are off unless `quickChecks` turns them on, so tests
// about the lesson itself see it at once.
export function renderApp(
  opts: { api?: FakeApi; screens?: Partial<Record<RegisteredScreen, ComponentType>>; surface?: Surface; quickChecks?: boolean } = {},
) {
  const api = opts.api ?? createFakeApi()
  const original = { ...SCREEN_REGISTRY }
  Object.assign(SCREEN_REGISTRY, opts.screens)
  onTestFinished(() => {
    cleanup()
    Object.assign(SCREEN_REGISTRY, original)
  })
  const user = userEvent.setup()
  return {
    api,
    user,
    ...render(
      <QuickChecksContext.Provider value={opts.quickChecks ?? false}>
        <App api={api} surface={opts.surface} />
      </QuickChecksContext.Provider>,
    ),
  }
}
