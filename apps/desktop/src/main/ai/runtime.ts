import { readFile } from 'node:fs/promises'
import { ApiError, type AiConnectionInput, type AiIssue, type AiMode, type AiStatusDTO } from '@allemni/contract'
import { AgentSdkLlm, FakeLlm, type AgentSdkAuth, type LlmErrorCode, type LlmPort, type SpendLedger } from '@allemni/ai'
import { localDayKey } from '@allemni/core'
import { type Db, getFirstUser, spentOnDay, updateUser, type UserRow } from '@allemni/db'
import { z } from 'zod'
import { createLedger } from './ledger'
import type { SecretStore } from './secrets'

export interface AiRuntime {
  /** null when AI is off or not configured: every caller then takes its non-AI fallback. */
  llm(): LlmPort | null
  status(): Promise<AiStatusDTO>
  configure(i: AiConnectionInput): Promise<AiStatusDTO>
  test(): Promise<AiStatusDTO>
}

export type Connect = (auth: AgentSdkAuth, ledger: SpendLedger) => LlmPort

type Problem = 'auth_failed' | 'unavailable'

/** What a failed connection test means for the status. Other errors say the connection itself works. */
const PROBLEM_FOR: Partial<Record<LlmErrorCode, Problem>> = {
  auth_failed: 'auth_failed',
  not_configured: 'unavailable',
  rate_limited: 'unavailable',
  unavailable: 'unavailable',
}

const PingSchema = z.strictObject({ ok: z.literal(true) })

/**
 * Owns the AI connection for the single learner. `override` replaces the real LLM (e2e fake AI and
 * service tests). Without `secrets`, the api_key mode cannot be configured. `findClaudeCode` looks for the
 * learner's own `claude` CLI each time claude_code is chosen, at launch and on "Check again"; without it there is none.
 */
export async function createAiRuntime(a: {
  db: Db
  clock: () => Date
  secrets?: SecretStore
  connect?: Connect
  override?: LlmPort
  findClaudeCode?: () => Promise<string | null>
}): Promise<AiRuntime> {
  const ledger = createLedger(a)
  const connect: Connect = a.connect ?? ((auth, l) => new AgentSdkLlm({ auth, ledger: l }))
  const findClaudeCode = a.findClaudeCode ?? (async () => null)
  let problem: Problem | null = null

  async function connectFor(mode: AiMode): Promise<LlmPort | null> {
    if (mode === 'claude_code') {
      const executablePath = await findClaudeCode().catch(() => null)
      return executablePath ? connect({ mode, executablePath }, ledger) : null
    }
    const apiKey = mode === 'api_key' ? a.secrets?.readApiKey() : null
    return apiKey ? connect({ mode: 'api_key', apiKey }, ledger) : null
  }

  /** Why a chosen mode has no connection; never set while one works. */
  function issueFor(mode: AiMode): AiIssue | null {
    if (llm()) return null
    if (mode === 'claude_code') return 'claude_code_missing'
    if (mode === 'api_key' && a.secrets?.state('anthropic') === 'unreadable') return 'key_unreadable'
    return null
  }

  async function requireUser(): Promise<UserRow> {
    const user = await getFirstUser(a.db)
    if (!user) throw new ApiError('no_user', 'Onboarding has not been completed')
    return user
  }

  let connected = await connectFor((await getFirstUser(a.db))?.aiMode ?? 'none')
  const llm = () => a.override ?? connected

  async function status(): Promise<AiStatusDTO> {
    const user = await requireUser()
    const spentTodayUsd = await spentOnDay(a.db, user.id, localDayKey(a.clock(), user.timeZone))
    const dailyBudgetUsd = user.dailyBudgetUsd
    const state: AiStatusDTO['state'] = !llm()
      ? 'not_configured'
      : (problem ?? (spentTodayUsd >= dailyBudgetUsd ? 'budget_exceeded' : 'ready'))
    return { mode: user.aiMode, hasKey: a.secrets?.readApiKey() != null, state, issue: issueFor(user.aiMode), spentTodayUsd, dailyBudgetUsd }
  }

  return {
    llm,
    status,

    async configure(i) {
      const user = await requireUser()
      if (i.mode === 'api_key') {
        if (i.apiKey) saveKey(a.secrets, i.apiKey)
        else if (a.secrets?.readApiKey() == null) throw new ApiError('invalid_input', 'No API key is stored', ['apiKey: required'])
      }
      if (i.mode === 'none') a.secrets?.clearApiKey()
      await updateUser(a.db, user.id, { aiMode: i.mode, dailyBudgetUsd: i.dailyBudgetUsd })
      connected = await connectFor(i.mode)
      problem = null
      return status()
    },

    async test() {
      // "Check again" for Claude Code: it may have been installed since.
      if (!a.override && (await requireUser()).aiMode === 'claude_code') {
        connected = await connectFor('claude_code')
        problem = null
      }
      const port = llm()
      if (port) {
        const r = await port.json({
          task: 'grade',
          system: 'You check that the connection works. Answer with the JSON object only.',
          prompt: 'Return {"ok": true}.',
          schema: PingSchema,
        })
        problem = r.ok ? null : (PROBLEM_FOR[r.error] ?? null)
      }
      return status()
    },
  }
}

function saveKey(secrets: SecretStore | undefined, key: string): void {
  if (!secrets) throw new ApiError('internal', 'Key storage is unavailable')
  try {
    secrets.saveApiKey(key)
  } catch (error) {
    throw new ApiError('internal', error instanceof Error ? error.message : 'The API key could not be saved')
  }
}

/**
 * The SDK's native CLI lives in a per-platform package. Packaged, it must run from app.asar.unpacked,
 * since a binary inside an asar cannot be spawned. In development the SDK finds it itself.
 */
export function sdkExecutablePath(a: {
  isPackaged: boolean
  resolve: (id: string) => string
  platform: NodeJS.Platform
  arch: string
}): string | undefined {
  if (!a.isPackaged) return undefined
  const binary = a.platform === 'win32' ? 'claude.exe' : 'claude'
  return a.resolve(`@anthropic-ai/claude-agent-sdk-${a.platform}-${a.arch}/${binary}`).replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked')
}

const FixtureSchema = z.strictObject({
  json: z.record(z.string(), z.array(z.unknown())).default({}),
  /** Beside `json`: for each of a task's values, text its system or prompt must contain (null: any). */
  when: z.record(z.string(), z.array(z.string().nullable())).default({}),
  chat: z.string().optional(),
})

/**
 * The e2e fake AI: each JSON call gets the first value listed for its task that its schema accepts (and whose
 * `when` text, if any, is in the request), so one task can serve several prompt shapes. Anything unlisted is `unavailable`. With `delayMs`
 * (ALLEMNI_FAKE_AI_DELAY_MS), every answer waits that long first, and an aborted call ends at once.
 */
export async function fakeLlmFromFixture(file: string, o: { delayMs?: number } = {}): Promise<LlmPort> {
  const fixture = FixtureSchema.parse(JSON.parse(await readFile(file, 'utf8')))
  const fake = new FakeLlm({
    json: (req) => {
      const when = fixture.when[req.task] ?? []
      const text = `${req.system}\n${req.prompt}`
      const fits = (i: number) => (when[i] ?? null) === null || text.includes(when[i] ?? '')
      return (fixture.json[req.task] ?? []).find((v, i) => fits(i) && req.schema.safeParse(v).success) ?? 'unavailable'
    },
    chat: () => fixture.chat ?? 'unavailable',
  })
  const delayMs = o.delayMs ?? 0
  if (delayMs <= 0) return fake
  return {
    async json(req) {
      await pause(delayMs, req.signal)
      return fake.json(req)
    },
    async *chat(req) {
      await pause(delayMs, req.signal)
      yield* fake.chat(req)
    },
  }
}

/** Waits `ms`, or until `signal` aborts; the fake then answers `aborted` itself. */
function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve()
    const timer = setTimeout(done, ms)
    function done() {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    signal?.addEventListener('abort', done, { once: true })
  })
}
