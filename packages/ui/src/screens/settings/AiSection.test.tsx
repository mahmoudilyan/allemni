import { screen, waitFor, within } from '@testing-library/react'
import type { AiStatusDTO, AllemniApi } from '@allemni/contract'
import { describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz'
const OFF: AiStatusDTO = { mode: 'none', hasKey: false, state: 'not_configured', issue: null, spentTodayUsd: 0, dailyBudgetUsd: 1 }
const KEY_SAVED: AiStatusDTO = { mode: 'api_key', hasKey: true, state: 'ready', issue: null, spentTodayUsd: 0.25, dailyBudgetUsd: 1 }

async function openAiSection(overrides: Partial<AllemniApi> = {}) {
  const api = createFakeApi(overrides)
  const rendered = renderApp({ api })
  const nav = await screen.findByRole('navigation')
  await rendered.user.click(within(nav).getByRole('button', { name: 'Settings' }))
  await rendered.user.click(await within(screen.getByRole('main')).findByRole('button', { name: 'AI for Gurus' }))
  const region = within(await screen.findByRole('region', { name: 'AI for Gurus' }))
  await region.findByRole('radiogroup', { name: 'Connection' })
  return { ...rendered, api, region }
}

describe('AI settings', () => {
  test('saving a key calls configureAi, then the field clears and only "Key saved" remains', async () => {
    let status = OFF
    const { region, user, api } = await openAiSection({
      getAiStatus: async () => status,
      configureAi: async () => (status = KEY_SAVED),
    })

    await user.click(region.getByRole('radio', { name: /Anthropic API key/ }))
    await user.type(region.getByLabelText('API key'), KEY)
    await user.click(region.getByRole('button', { name: 'Save key' }))

    expect(api.calls.configureAi).toEqual([{ mode: 'api_key', apiKey: KEY, dailyBudgetUsd: 1 }])
    expect(await region.findByText('Key saved')).toBeInTheDocument()
    expect(screen.queryByDisplayValue(KEY)).toBeNull()
    expect(region.queryByLabelText('API key')).toBeNull()
  })

  test('a key that is not an Anthropic key shows an inline error and is not sent', async () => {
    const { region, user, api } = await openAiSection()
    await user.click(region.getByRole('radio', { name: /Anthropic API key/ }))
    const field = region.getByLabelText('API key')
    await user.type(field, 'sk-proj-abcdefghijklmnopqrstuvwxyz')
    await user.click(region.getByRole('button', { name: 'Save key' }))

    expect(api.calls.configureAi).toEqual([])
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveAccessibleDescription(/starts with sk-ant-/)
  })

  test('a stored key is never shown; Remove turns AI off', async () => {
    let status = KEY_SAVED
    const { region, user, api } = await openAiSection({
      getAiStatus: async () => status,
      configureAi: async () => (status = OFF),
    })

    expect(await region.findByText('Key saved')).toBeInTheDocument()
    expect(region.queryByLabelText('API key')).toBeNull()
    await user.click(region.getByRole('button', { name: 'Remove key' }))

    expect(api.calls.configureAi).toEqual([{ mode: 'none', dailyBudgetUsd: 1 }])
    expect(await region.findByRole('radio', { name: 'Off' })).toBeChecked()
  })

  test('the API key comes first and is recommended; there is no Claude login', async () => {
    const { region } = await openAiSection()
    expect(region.getAllByRole('radio').map((r) => r.getAttribute('value'))).toEqual(['api_key', 'claude_code', 'none'])
    expect(region.getByRole('radio', { name: 'Anthropic API key (recommended)' })).toBeInTheDocument()
    expect(region.queryByText(/Claude login/)).toBeNull()
  })

  test('choosing Claude Code saves right away and checks it, with a note on whose plan it uses', async () => {
    let status = OFF
    const { region, user, api } = await openAiSection({
      getAiStatus: async () => status,
      configureAi: async () => (status = { ...OFF, mode: 'claude_code', state: 'ready' }),
      testAi: async () => status,
    })
    const radio = region.getByRole('radio', { name: 'Use my Claude Code' })
    expect(radio).toHaveAccessibleDescription(/your own Claude plan and under Anthropic’s terms/)
    await user.click(radio)
    expect(api.calls.configureAi).toEqual([{ mode: 'claude_code', dailyBudgetUsd: 1 }])
    await waitFor(() => expect(api.calls.testAi).toHaveLength(1))
    expect(await region.findByText('Connected')).toBeInTheDocument()
    expect(region.queryByRole('list', { name: 'Set up Claude Code' })).toBeNull()
  })

  test('Claude Code not found: install, sign in in Terminal, then Check again', async () => {
    let installed = false
    const missing: AiStatusDTO = { ...OFF, mode: 'claude_code', issue: 'claude_code_missing' }
    const ready: AiStatusDTO = { ...OFF, mode: 'claude_code', state: 'ready' }
    const { region, user, api } = await openAiSection({
      getAiStatus: async () => missing,
      testAi: async () => (installed ? ready : missing),
    })
    expect(await region.findByText('Allemni couldn’t find Claude Code on this computer.')).toBeInTheDocument()
    const steps = region.getByRole('list', { name: 'Set up Claude Code' })
    expect(within(steps).getAllByRole('listitem')).toHaveLength(3)
    expect(within(steps).getByText('curl -fsSL https://claude.ai/install.sh | bash')).toBeInTheDocument()
    expect(region.queryByRole('button', { name: 'Test connection' })).toBeNull()

    installed = true
    await user.click(region.getByRole('button', { name: 'Check again' }))
    expect(api.calls.testAi).toHaveLength(1)
    expect(await region.findByText('Connected')).toBeInTheDocument()
    expect(region.queryByRole('list', { name: 'Set up Claude Code' })).toBeNull()
  })

  test('Claude Code installed but signed out: only the sign-in steps', async () => {
    const { region } = await openAiSection({ getAiStatus: async () => ({ ...OFF, mode: 'claude_code', state: 'auth_failed' }) })
    expect(await region.findByText(/isn’t signed in/)).toBeInTheDocument()
    const steps = region.getByRole('list', { name: 'Set up Claude Code' })
    expect(within(steps).getAllByRole('listitem')).toHaveLength(2)
    expect(within(steps).queryByText(/install\.sh/)).toBeNull()
  })

  test('a saved key that can’t be decrypted asks for it again instead of showing AI off', async () => {
    const { region } = await openAiSection({ getAiStatus: async () => ({ ...OFF, mode: 'api_key', issue: 'key_unreadable' }) })
    expect(await region.findByText('Your saved key can’t be read anymore. Enter it again.')).toHaveAttribute('role', 'alert')
    expect(region.getByLabelText('API key')).toBeInTheDocument()
    expect(region.queryByText(/AI is off/)).toBeNull()
  })

  test('shows the state and today’s spend against the budget', async () => {
    const { region } = await openAiSection({ getAiStatus: async () => KEY_SAVED })
    expect(await region.findByText('Connected')).toBeInTheDocument()
    expect(region.getByText('$0.25 of $1.00 spent today')).toBeInTheDocument()
  })

  test('Test calls testAi and shows the new state', async () => {
    const { region, user, api } = await openAiSection({
      getAiStatus: async () => KEY_SAVED,
      testAi: async () => ({ ...KEY_SAVED, state: 'auth_failed' }),
    })
    await user.click(await region.findByRole('button', { name: 'Test connection' }))
    expect(api.calls.testAi).toHaveLength(1)
    expect(await region.findByText(/Couldn’t connect/)).toBeInTheDocument()
  })

  test('a new budget is saved with the current mode; out-of-range values are not sent', async () => {
    const { region, user, api } = await openAiSection()
    const budget = region.getByRole('spinbutton', { name: 'Daily budget (USD)' })

    await user.clear(budget)
    await user.type(budget, '60')
    await user.tab()
    expect(api.calls.configureAi).toEqual([])
    expect(budget).toHaveAttribute('aria-invalid', 'true')

    await user.clear(budget)
    await user.type(budget, '2.5')
    await user.tab()
    await waitFor(() => expect(api.calls.configureAi).toEqual([{ mode: 'none', dailyBudgetUsd: 2.5 }]))
  })

  test('with a key saved, a new budget is saved without the key', async () => {
    const { region, user, api } = await openAiSection({ getAiStatus: async () => KEY_SAVED })
    const budget = await region.findByRole('spinbutton', { name: 'Daily budget (USD)' })
    expect(budget).toBeEnabled()
    await user.clear(budget)
    await user.type(budget, '0.5')
    await user.tab()
    // The save runs after blur; under a loaded test run it can land a tick later.
    await waitFor(() => expect(api.calls.configureAi).toEqual([{ mode: 'api_key', dailyBudgetUsd: 0.5 }]))
  })

  test('Arabic interface labels the section and modes in Arabic with Latin digits', async () => {
    const api = createFakeApi({ getAiStatus: async () => KEY_SAVED }, { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } })
    const { user } = renderApp({ api })
    const nav = await screen.findByRole('navigation')
    await user.click(within(nav).getByRole('button', { name: 'الإعدادات' }))
    await user.click(await within(screen.getByRole('main')).findByRole('button', { name: 'الذكاء الاصطناعي للمرشدين' }))
    const region = within(await screen.findByRole('region', { name: 'الذكاء الاصطناعي للمرشدين' }))

    expect(await region.findByRole('radio', { name: 'إيقاف' })).toBeInTheDocument()
    expect(region.getByText('تم حفظ المفتاح')).toBeInTheDocument()
    expect(region.getByText(/^أُنفق اليوم/)).not.toHaveTextContent(/[٠-٩]/)
  })
})
