import {
  BUILTIN_TOOL_NAMES,
  createSdkMcpServer,
  query as sdkQuery,
  tool,
  type EffortLevel,
  type Options,
  type SDKAssistantMessageError,
  type SDKResultMessage,
  type SDKResultSuccess,
  type SdkMcpToolDefinition,
} from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { MODEL_FOR } from './models'
import type { AiTask, ChatEvent, ChatMessage, ChatRequest, JsonRequest, LlmErrorCode, LlmPort, LlmResult, Usage } from './port'
import type { ToolDef } from './tools'

/**
 * `claude_code`: run the learner's own installed Claude Code (`claude`), signed in with their own plan. Allemni never
 * reads, copies or stores that sign-in; the CLI handles it.
 */
export type AgentSdkAuth = { mode: 'api_key'; apiKey: string } | { mode: 'claude_code'; executablePath: string }

export interface SpendLedger {
  spentToday(): Promise<number>
  budgetUsd(): Promise<number>
  record(task: AiTask, r: LlmResult<unknown>): Promise<void>
}

export interface AgentSdkLlmOptions {
  auth: AgentSdkAuth
  ledger: SpendLedger
  /** The SDK's bundled CLI (packaged app). Ignored in `claude_code` mode, which runs the learner's own. */
  executablePath?: string
  query?: typeof sdkQuery
}

/**
 * Turns for a structured answer: the answer, plus room for the SDK to ask again when it missed the schema.
 * With one turn, any answer the SDK sent back for correction ended the run with "Reached maximum number of turns".
 */
const JSON_TURNS = 3
/** What the SDK throws when a run used up its turns; that is a bad answer, not a provider outage. */
const TURN_LIMIT = /maximum number of turns/i
/** What a Claude Code that is not signed in (or whose sign-in expired) says, as an error result or when it exits. */
const NOT_SIGNED_IN = /not logged in|please run \/login|invalid api key|authentication_error|oauth token (has )?expired/i

const SERVER = 'allemni'
const TOOL_PREFIX = `mcp__${SERVER}__`

/** The Agent SDK's built-in web tools (checked against `BUILTIN_TOOL_NAMES` in sdk.d.ts 0.3.322). Only `research` may use them. */
const WEB_TOOLS = ['WebSearch', 'WebFetch'] as const

/**
 * Collects the URLs WebFetch really fetched. A URL counts once its `tool_result` arrives without `is_error`, and,
 * when the SDK attaches the structured output, with an HTTP code below 400 and not detached (still running).
 * The model's own text never adds a URL.
 */
class FetchLog {
  readonly fetched: string[] = []
  private readonly pending = new Map<string, string>()

  toolUse(block: { id: string; name: string; input: unknown }): void {
    if (block.name !== 'WebFetch') return
    const url = (block.input as { url?: unknown } | null)?.url
    if (typeof url === 'string') this.pending.set(block.id, url)
  }

  toolResults(content: unknown, structured: unknown): void {
    if (!Array.isArray(content)) return
    const results = content.filter((b): b is { type: 'tool_result'; tool_use_id: string; is_error?: boolean } => b?.type === 'tool_result')
    for (const r of results) {
      const url = this.pending.get(r.tool_use_id)
      if (url === undefined) continue
      // The structured output is per message, so it only speaks for a message with one result.
      const out = results.length === 1 && structured && typeof structured === 'object' ? (structured as { code?: unknown; detachedToolCall?: unknown }) : {}
      if (out.detachedToolCall === true) continue
      this.pending.delete(r.tool_use_id)
      if (r.is_error === true || (typeof out.code === 'number' && out.code >= 400)) continue
      if (!this.fetched.includes(url)) this.fetched.push(url)
    }
  }
}

const ASSISTANT_ERROR: Record<SDKAssistantMessageError, LlmErrorCode> = {
  authentication_failed: 'auth_failed',
  oauth_org_not_allowed: 'auth_failed',
  account_on_hold: 'auth_failed',
  verification_required: 'auth_failed',
  cloud_credential_error: 'auth_failed',
  billing_error: 'unavailable',
  rate_limit: 'rate_limited',
  overloaded: 'rate_limited',
  invalid_request: 'unavailable',
  model_not_found: 'unavailable',
  server_error: 'unavailable',
  unknown: 'unavailable',
  max_output_tokens: 'invalid_output',
}

const RESULT_ERROR: Record<Exclude<SDKResultMessage['subtype'], 'success'>, LlmErrorCode> = {
  error_max_structured_output_retries: 'invalid_output',
  error_max_turns: 'invalid_output',
  error_max_budget_usd: 'budget_exceeded',
  error_during_execution: 'unavailable',
}

type Attempt = { ok: true; result: SDKResultSuccess; usage: Usage } | { ok: false; error: LlmErrorCode; detail?: string; usage?: Usage }

export function sdkTool(def: ToolDef): SdkMcpToolDefinition<z.ZodRawShape> {
  return tool(def.name, def.description, def.input, async (args) => {
    try {
      return { content: [{ type: 'text', text: await def.run(args) }] }
    } catch (e) {
      return {
        content: [{ type: 'text', text: `Error: ${(e as Error).message}` }],
        isError: true,
      }
    }
  })
}

function usageOf(r: SDKResultMessage, model: string): Usage {
  const perModel = Object.values(r.modelUsage ?? {})
  return {
    inputTokens: perModel.reduce((n, u) => n + u.inputTokens, 0),
    outputTokens: perModel.reduce((n, u) => n + u.outputTokens, 0),
    costUsd: r.total_cost_usd,
    model,
  }
}

function addUsage(a: Usage | undefined, b: Usage | undefined): Usage | undefined {
  if (!a || !b) return a ?? b
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    costUsd: a.costUsd + b.costUsd,
    model: a.model,
  }
}

function transcript(messages: ChatMessage[]): string {
  return messages.map((m) => `<${m.role}>\n${m.text}\n</${m.role}>`).join('\n\n')
}

export class AgentSdkLlm implements LlmPort {
  private readonly query: typeof sdkQuery

  constructor(private readonly opts: AgentSdkLlmOptions) {
    this.query = opts.query ?? sdkQuery
  }

  async json<T>(req: JsonRequest<T>): Promise<LlmResult<T>> {
    const result = await this.jsonResult(req)
    await this.opts.ledger.record(req.task, result)
    return result
  }

  async *chat(req: ChatRequest): AsyncIterable<ChatEvent> {
    const result = yield* this.chatResult(req)
    await this.opts.ledger.record(req.task, result)
    yield { type: 'done', result }
  }

  private async jsonResult<T>(req: JsonRequest<T>): Promise<LlmResult<T>> {
    if (await this.overBudget()) return { ok: false, error: 'budget_exceeded' }
    const schema = z.toJSONSchema(req.schema, { target: 'draft-7' }) as Record<string, unknown>
    const web = req.task === 'research' ? req.web : undefined
    const log = web ? new FetchLog() : undefined
    let usage: Usage | undefined
    let detail: string | undefined
    for (const effort of [undefined, 'low'] as const) {
      const attempt = await drain(
        this.attempt(
          req.task,
          req.prompt,
          req.signal,
          {
            systemPrompt: req.system,
            maxTurns: web ? web.maxUses + JSON_TURNS : JSON_TURNS,
            outputFormat: { type: 'json_schema', schema },
            ...(effort ? { effort: effort satisfies EffortLevel } : {}),
          },
          log,
        ),
      )
      usage = addUsage(usage, attempt.usage)
      if (!attempt.ok && attempt.error !== 'invalid_output') return { ...attempt, usage }
      if (attempt.ok) {
        const parsed = req.schema.safeParse(attempt.result.structured_output)
        if (parsed.success)
          return {
            ok: true,
            value: parsed.data,
            usage: usage ?? attempt.usage,
            ...(log ? { fetched: [...log.fetched] } : {}),
          }
        detail = parsed.error.message
      } else {
        detail = attempt.detail
      }
    }
    return { ok: false, error: 'invalid_output', detail, usage }
  }

  private async *chatResult(req: ChatRequest): AsyncGenerator<ChatEvent, LlmResult<string>> {
    if (await this.overBudget()) return { ok: false, error: 'budget_exceeded' }
    const attempt = yield* this.attempt(req.task, transcript(req.messages), req.signal, {
      systemPrompt: req.system,
      maxTurns: 4,
      includePartialMessages: true,
      mcpServers: {
        [SERVER]: createSdkMcpServer({
          name: SERVER,
          tools: req.tools.map(sdkTool),
        }),
      },
    })
    if (!attempt.ok) return attempt
    return { ok: true, value: attempt.result.result, usage: attempt.usage }
  }

  private async overBudget(): Promise<boolean> {
    const [spent, budget] = await Promise.all([this.opts.ledger.spentToday(), this.opts.ledger.budgetUsd()])
    return spent >= budget
  }

  private env(): Record<string, string | undefined> {
    const env: Record<string, string | undefined> = {
      ...process.env,
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    }
    if (this.opts.auth.mode === 'api_key') env.ANTHROPIC_API_KEY = this.opts.auth.apiKey
    else delete env.ANTHROPIC_API_KEY
    return env
  }

  private executable(): Pick<Options, 'pathToClaudeCodeExecutable'> {
    const path = this.opts.auth.mode === 'claude_code' ? this.opts.auth.executablePath : this.opts.executablePath
    return path ? { pathToClaudeCodeExecutable: path } : {}
  }

  /** `web`: allow the built-in web tools and log what WebFetch fetched; only the `research` JSON path passes it. */
  private async *attempt(task: AiTask, prompt: string, signal: AbortSignal | undefined, call: Options, web?: FetchLog): AsyncGenerator<ChatEvent, Attempt> {
    const model = MODEL_FOR[task]
    const controller = new AbortController()
    if (signal?.aborted) return { ok: false, error: 'aborted' }
    signal?.addEventListener('abort', () => controller.abort(), { once: true })
    const options: Options = {
      ...call,
      model,
      abortController: controller,
      settingSources: [],
      strictMcpConfig: true,
      skills: [],
      permissionMode: 'dontAsk',
      disallowedTools: web ? BUILTIN_TOOL_NAMES.filter((t) => !(WEB_TOOLS as readonly string[]).includes(t)) : [...BUILTIN_TOOL_NAMES],
      allowedTools: web ? [`${TOOL_PREFIX}*`, ...WEB_TOOLS] : [`${TOOL_PREFIX}*`],
      env: this.env(),
      ...this.executable(),
    }

    let assistantError: LlmErrorCode | undefined
    let final: SDKResultMessage | undefined
    try {
      for await (const m of this.query({ prompt, options })) {
        if (m.type === 'stream_event') {
          if (m.event.type === 'content_block_delta' && m.event.delta.type === 'text_delta')
            yield { type: 'delta', text: m.event.delta.text }
        } else if (m.type === 'assistant') {
          if (m.error) assistantError ??= ASSISTANT_ERROR[m.error] ?? 'unavailable'
          for (const block of m.message.content) {
            if (block.type !== 'tool_use') continue
            web?.toolUse(block)
            yield { type: 'tool', name: block.name.replace(TOOL_PREFIX, '') }
          }
        } else if (m.type === 'user') {
          web?.toolResults(m.message.content, m.tool_use_result)
        } else if (m.type === 'result') {
          final = m
        }
      }
    } catch (e) {
      if (controller.signal.aborted) return { ok: false, error: 'aborted' }
      const detail = (e as Error).message
      return { ok: false, error: TURN_LIMIT.test(detail) ? 'invalid_output' : NOT_SIGNED_IN.test(detail) ? 'auth_failed' : 'unavailable', detail }
    }
    if (controller.signal.aborted) return { ok: false, error: 'aborted' }
    if (!final) return { ok: false, error: 'unavailable', detail: 'no result message' }
    const usage = usageOf(final, model)
    if (assistantError) return { ok: false, error: assistantError, usage }
    if (final.subtype !== 'success')
      return {
        ok: false,
        error: RESULT_ERROR[final.subtype],
        detail: final.subtype,
        usage,
      }
    if (final.is_error) return { ok: false, error: NOT_SIGNED_IN.test(final.result) ? 'auth_failed' : 'unavailable', detail: final.result, usage }
    return { ok: true, result: final, usage }
  }
}

async function drain<R>(gen: AsyncGenerator<unknown, R>): Promise<R> {
  for (;;) {
    const step = await gen.next()
    if (step.done) return step.value
  }
}
