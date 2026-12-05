import { screen, waitFor, within } from '@testing-library/react'
import { ApiError, type AiStatusDTO, type AppStateDTO } from '@allemni/contract'
import { afterEach, describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_PLAN } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

function firstRun() {
  return renderApp({ api: createFakeApi({}, { user: null }) })
}

/** The AI step after Get started: skip it. */
async function notNow(user: ReturnType<typeof renderApp>['user']) {
  await screen.findByRole('heading', { level: 1, name: 'Turn on AI?' })
  await user.click(screen.getByRole('button', { name: 'Not now' }))
}

describe('Welcome (first run)', () => {
  test('a fresh install opens on Welcome, with no sidebar', async () => {
    firstRun()
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome to Allemni' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Explanations in')).toHaveValue('en')
  })

  test('a name is required before anything is saved', async () => {
    const { api, user } = firstRun()
    await user.click(await screen.findByRole('button', { name: 'Get started' }))
    expect(await screen.findByText('Enter your name.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Your name' })).toHaveAttribute('aria-invalid', 'true')
    expect(api.calls.completeOnboarding).toEqual([])
  })

  test('Get started creates the learner with no plan and opens the New plan window', async () => {
    const { api, user } = firstRun()
    await user.type(await screen.findByRole('textbox', { name: 'Your name' }), '  Mahmoud ')
    await user.selectOptions(screen.getByLabelText('Explanations in'), 'ar')
    await user.click(screen.getByRole('button', { name: 'Get started' }))
    await notNow(user)

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { level: 2, name: 'Type' })).toBeInTheDocument()
    expect(api.calls.completeOnboarding).toEqual([expect.objectContaining({ displayName: 'Mahmoud', locale: 'en' })])
    // The learner starts with no plan: the one completeOnboarding makes is archived.
    expect(api.calls.archivePlan).toEqual([{ id: FAKE_PLAN.id }])
    expect(api.calls.setLocale).toEqual([{ locale: 'ar', scope: 'explanation' }])
  })

  test('closing the window shows "Create your first plan", never an empty Today', async () => {
    const { user } = firstRun()
    await user.type(await screen.findByRole('textbox', { name: 'Your name' }), 'Mahmoud')
    await user.click(screen.getByRole('button', { name: 'Get started' }))
    await notNow(user)
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const main = screen.getByRole('main')
    expect(within(main).getByRole('heading', { name: 'Create your first plan' })).toBeInTheDocument()
    expect(within(main).queryByRole('button', { name: 'Start session' })).not.toBeInTheDocument()
    await user.click(within(main).getByRole('button', { name: 'New plan' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  test('double-clicking Get started creates the learner once', async () => {
    let finish: (s: AppStateDTO) => void = () => {}
    const api = createFakeApi(
      { completeOnboarding: () => new Promise<AppStateDTO>((resolve) => (finish = resolve)) },
      { user: null },
    )
    const { user } = renderApp({ api })
    await user.type(await screen.findByRole('textbox', { name: 'Your name' }), 'Mahmoud')
    const start = screen.getByRole('button', { name: 'Get started' })
    await user.dblClick(start)

    expect(api.calls.completeOnboarding).toHaveLength(1)
    expect(start).toBeDisabled()
    expect(start).toHaveAttribute('aria-busy', 'true')
    finish(await createFakeApi().getAppState())
  })

  test('a learner who already exists (a retry) still reaches the New plan window', async () => {
    // The first load finds no learner, so Welcome shows; later loads find the one a prior try made.
    const fresh = createFakeApi({}, { user: null })
    const existing = createFakeApi()
    let loads = 0
    const api = createFakeApi(
      {
        completeOnboarding: () => Promise.reject(new ApiError('already_onboarded', 'user exists')),
        getAppState: () => (loads++ === 0 ? fresh : existing).getAppState(),
      },
      { user: null },
    )
    const { user } = renderApp({ api })
    await user.type(await screen.findByRole('textbox', { name: 'Your name' }), 'Mahmoud')
    await user.click(screen.getByRole('button', { name: 'Get started' }))
    await notNow(user)

    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByText('Couldn’t save. Try again.')).not.toBeInTheDocument()
  })

  test('a failed save shows an error and lets you try again', async () => {
    let fail = true
    const base = createFakeApi({}, { user: null })
    const api = createFakeApi(
      {
        completeOnboarding: (i) => (fail ? Promise.reject(new Error('disk full')) : base.completeOnboarding(i)),
        getAppState: () => base.getAppState(),
      },
      { user: null },
    )
    const { user } = renderApp({ api })
    await user.type(await screen.findByRole('textbox', { name: 'Your name' }), 'Mahmoud')
    const start = screen.getByRole('button', { name: 'Get started' })
    await user.click(start)
    expect(await screen.findByText('Couldn’t save. Try again.')).toBeInTheDocument()

    fail = false
    await waitFor(() => expect(start).toBeEnabled())
    await user.click(start)
    await notNow(user)
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(api.calls.completeOnboarding).toHaveLength(2)
  })

  test('the AI step says what AI does, offers the three choices with the budget, and Not now changes nothing', async () => {
    const { api, user } = firstRun()
    await user.type(await screen.findByRole('textbox', { name: 'Your name' }), 'Mahmoud')
    await user.click(screen.getByRole('button', { name: 'Get started' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Turn on AI?' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const uses = screen.getByRole('region', { name: 'What AI does here' })
    expect(within(uses).getAllByRole('listitem')).toHaveLength(3)
    const choices = await screen.findByRole('radiogroup', { name: 'Connection' })
    expect(within(choices).getAllByRole('radio').map((r) => r.getAttribute('value'))).toEqual(['api_key', 'claude_code', 'none'])
    // The API key is suggested: its field is already open, though nothing is saved yet.
    expect(within(choices).getByRole('radio', { name: 'Anthropic API key (recommended)' })).toBeChecked()
    expect(screen.getByLabelText('API key')).toBeInTheDocument()
    expect(screen.getByText(/Your daily budget, \$1\.00 to start, caps it/)).toBeInTheDocument()
    expect(screen.getByText(/The built-in Turkish course works without AI/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Not now' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(api.calls.configureAi).toEqual([])
  })

  test('connecting in the AI step turns Not now into Continue', async () => {
    let status: AiStatusDTO = { mode: 'none', hasKey: false, state: 'not_configured', issue: null, spentTodayUsd: 0, dailyBudgetUsd: 1 }
    const api = createFakeApi(
      {
        getAiStatus: async () => status,
        configureAi: async (i) => (status = { ...status, mode: i.mode, state: 'ready' }),
        testAi: async () => status,
      },
      { user: null },
    )
    const { user } = renderApp({ api })
    await user.type(await screen.findByRole('textbox', { name: 'Your name' }), 'Mahmoud')
    await user.click(screen.getByRole('button', { name: 'Get started' }))
    await user.click(await screen.findByRole('radio', { name: 'Use my Claude Code' }))

    await user.click(await screen.findByRole('button', { name: 'Continue' }))
    expect(api.calls.configureAi).toEqual([{ mode: 'claude_code', dailyBudgetUsd: 1 }])
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  test('the interface language switches in place, in Arabic', async () => {
    const { user } = firstRun()
    const group = await screen.findByRole('radiogroup', { name: 'Language' })
    await user.click(within(group).getByRole('radio', { name: 'العربية' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'مرحبًا بك في علّمني' })).toBeInTheDocument()
    expect(document.documentElement.dir).toBe('rtl')
    expect(screen.getByLabelText('لغة الشرح')).toHaveValue('ar')
  })
})
