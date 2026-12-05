import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type OnboardingInput } from '@allemni/contract'
import { FakeLlm, type AgentSdkAuth, type SpendLedger } from '@allemni/ai'
import { getFirstUser, logAiCall, openDb } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createAiRuntime } from '../ai/runtime'
import { createSecretStore, type SafeStorageLike } from '../ai/secrets'
import { createContext } from './context'
import { createApi } from './index'

const NOW = new Date('2026-11-11T09:00:00Z')
const KEY = 'sk-ant-api03-test-key-0123456789'

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'en',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: null,
  minutesPerDay: 20,
}

/** Reversible but not plaintext, like the OS keychain-backed safeStorage. */
const fakeSafeStorage: SafeStorageLike = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(`enc:${Buffer.from(s).toString('base64')}`),
  decryptString: (b) => Buffer.from(b.toString().replace(/^enc:/, ''), 'base64').toString(),
}

async function setup(script: ConstructorParameters<typeof FakeLlm>[0] = {}, o: { claude?: () => string | null } = {}) {
  const db = await openDb({})
  const clock = () => NOW
  const dir = await mkdtemp(join(tmpdir(), 'allemni-secrets-'))
  const connected: AgentSdkAuth[] = []
  const ledgers: SpendLedger[] = []
  const ai = await createAiRuntime({
    db,
    clock,
    secrets: createSecretStore({ safeStorage: fakeSafeStorage, userDataDir: dir }),
    connect: (auth, ledger) => {
      connected.push(auth)
      ledgers.push(ledger)
      return new FakeLlm(script)
    },
    findClaudeCode: async () => o.claude?.() ?? null,
  })
  const ctx = await createContext({ db, clock, ai })
  const api = createApi(ctx)
  await api.completeOnboarding(onboarding)
  const user = await getFirstUser(db)
  if (!user) throw new Error('no user')
  return { ctx, api, dir, connected, ledgers, userId: user.id }
}

describe('AI settings', () => {
  it('a fresh learner has AI off and no LLM', async () => {
    const { ctx, api } = await setup()
    expect(await api.getAiStatus()).toEqual({ mode: 'none', hasKey: false, state: 'not_configured', issue: null, spentTodayUsd: 0, dailyBudgetUsd: 1 })
    expect(ctx.ai.llm()).toBeNull()
  })

  it('configureAi api_key stores the key encrypted and the DTO only has hasKey: true', async () => {
    const { ctx, api, dir, connected } = await setup()
    const status = await api.configureAi({ mode: 'api_key', apiKey: KEY, dailyBudgetUsd: 2 })
    expect(status).toEqual({ mode: 'api_key', hasKey: true, state: 'ready', issue: null, spentTodayUsd: 0, dailyBudgetUsd: 2 })

    const file = join(dir, 'secrets', 'anthropic.key')
    expect((await readFile(file)).toString()).not.toContain(KEY)
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    expect(ctx.ai.llm()).not.toBeNull()
    expect(connected).toEqual([{ mode: 'api_key', apiKey: KEY }])
  })

  it('getAiStatus never returns the key', async () => {
    const { api } = await setup()
    await api.configureAi({ mode: 'api_key', apiKey: KEY })
    expect(JSON.stringify(await api.getAiStatus())).not.toContain(KEY)
    expect(JSON.stringify(await api.testAi())).not.toContain(KEY)
  })

  it('the key survives a restart of the runtime', async () => {
    const { ctx, api, dir } = await setup()
    await api.configureAi({ mode: 'api_key', apiKey: KEY })
    const connected: AgentSdkAuth[] = []
    const again = await createAiRuntime({
      db: ctx.db,
      clock: () => NOW,
      secrets: createSecretStore({ safeStorage: fakeSafeStorage, userDataDir: dir }),
      connect: (auth) => {
        connected.push(auth)
        return new FakeLlm({})
      },
    })
    expect(again.llm()).not.toBeNull()
    expect(connected).toEqual([{ mode: 'api_key', apiKey: KEY }])
  })

  it('switching to none removes the key and the LLM', async () => {
    const { ctx, api, dir } = await setup()
    await api.configureAi({ mode: 'api_key', apiKey: KEY })
    expect(await api.configureAi({ mode: 'none' })).toMatchObject({ mode: 'none', hasKey: false, state: 'not_configured' })
    await expect(stat(join(dir, 'secrets', 'anthropic.key'))).rejects.toThrow()
    expect(ctx.ai.llm()).toBeNull()
  })

  it('api_key without a key keeps the stored key and changes only the budget; with none stored it is invalid', async () => {
    const { api, connected } = await setup()
    await expect(api.configureAi({ mode: 'api_key', dailyBudgetUsd: 3 })).rejects.toMatchObject({ code: 'invalid_input' })
    await api.configureAi({ mode: 'api_key', apiKey: KEY, dailyBudgetUsd: 2 })
    expect(await api.configureAi({ mode: 'api_key', dailyBudgetUsd: 0.5 })).toEqual({
      mode: 'api_key', hasKey: true, state: 'ready', issue: null, spentTodayUsd: 0, dailyBudgetUsd: 0.5,
    })
    expect(connected.at(-1)).toEqual({ mode: 'api_key', apiKey: KEY })
  })

  it('claude_code runs the claude found on this Mac, without a key', async () => {
    const { api, connected } = await setup({}, { claude: () => '/Users/me/.local/bin/claude' })
    expect(await api.configureAi({ mode: 'claude_code' })).toMatchObject({ mode: 'claude_code', hasKey: false, state: 'ready', issue: null })
    expect(connected).toEqual([{ mode: 'claude_code', executablePath: '/Users/me/.local/bin/claude' }])
  })

  it('claude_code without claude installed says so; Check again (testAi) finds it once installed', async () => {
    let installed: string | null = null
    const { ctx, api, connected } = await setup({ json: () => ({ ok: true }) }, { claude: () => installed })
    expect(await api.configureAi({ mode: 'claude_code' })).toMatchObject({ mode: 'claude_code', state: 'not_configured', issue: 'claude_code_missing' })
    expect(ctx.ai.llm()).toBeNull()
    expect(connected).toEqual([])

    installed = '/opt/homebrew/bin/claude'
    expect(await api.testAi()).toMatchObject({ mode: 'claude_code', state: 'ready', issue: null })
    expect(connected).toEqual([{ mode: 'claude_code', executablePath: '/opt/homebrew/bin/claude' }])
  })

  it('claude_code that is not signed in is auth_failed after the test', async () => {
    const { api } = await setup({ json: () => 'auth_failed' }, { claude: () => '/usr/local/bin/claude' })
    await api.configureAi({ mode: 'claude_code' })
    expect(await api.testAi()).toMatchObject({ mode: 'claude_code', state: 'auth_failed', issue: null })
  })

  it('a saved key that can no longer be decrypted says so, instead of plain "off"', async () => {
    const { ctx, api, dir } = await setup()
    await api.configureAi({ mode: 'api_key', apiKey: KEY })
    // The app was renamed or re-signed: the keychain no longer opens the old file.
    const again = await createAiRuntime({
      db: ctx.db,
      clock: () => NOW,
      secrets: createSecretStore({ safeStorage: { ...fakeSafeStorage, decryptString: () => { throw new Error('cannot decrypt') } }, userDataDir: dir }),
      connect: () => new FakeLlm({}),
    })
    expect(again.llm()).toBeNull()
    expect(await again.status()).toMatchObject({ mode: 'api_key', hasKey: false, state: 'not_configured', issue: 'key_unreadable' })
  })

  it('testAi reports an auth failure until reconfigured', async () => {
    const { api } = await setup({ json: () => 'auth_failed' })
    await api.configureAi({ mode: 'api_key', apiKey: KEY })
    expect((await api.testAi()).state).toBe('auth_failed')
    expect((await api.getAiStatus()).state).toBe('auth_failed')
    expect((await api.configureAi({ mode: 'api_key', apiKey: KEY })).state).toBe('ready')
  })

  it('the ledger sums today’s spend and the status shows budget_exceeded', async () => {
    const { ctx, api, ledgers, userId } = await setup()
    await api.configureAi({ mode: 'api_key', apiKey: KEY })
    const [ledger] = ledgers
    if (!ledger) throw new Error('no ledger')
    await ledger.record('generate', { ok: true, value: {}, usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.6, model: 'm' } })
    await ledger.record('grade', { ok: false, error: 'invalid_output', usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.5, model: 'm' } })
    await logAiCall(ctx.db, {
      userId, task: 'grade', model: 'm', ok: true, inputTokens: 0, outputTokens: 0, costUsd: 9, localDay: '2026-11-10', now: NOW,
    })
    expect(await ledger.spentToday()).toBeCloseTo(1.1)
    expect(await ledger.budgetUsd()).toBe(1)
    expect(await api.getAiStatus()).toMatchObject({ state: 'budget_exceeded', dailyBudgetUsd: 1 })
    expect((await api.getAiStatus()).spentTodayUsd).toBeCloseTo(1.1)
  })
})
