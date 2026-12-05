import type { z } from 'zod'
import type { ToolDef } from './tools'

/** `research` finds a plan's sources (the only task that may use the web); `plan` writes a plan's rungs. */
export type AiTask = 'tutor' | 'generate' | 'validate' | 'grade' | 'extract' | 'summarize' | 'research' | 'plan'

export const LLM_ERROR_CODES = [
  'not_configured',
  'auth_failed',
  'budget_exceeded',
  'rate_limited',
  'invalid_output',
  'aborted',
  'unavailable',
] as const
export type LlmErrorCode = (typeof LLM_ERROR_CODES)[number]

export interface Usage {
  inputTokens: number
  outputTokens: number
  costUsd: number
  model: string
}

export type LlmResult<T> =
  | {
      ok: true
      value: T
      usage: Usage
      /** URLs a `research` call fetched without error, in order; only set when the request asked for the web. */
      fetched?: string[]
    }
  | { ok: false; error: LlmErrorCode; detail?: string; usage?: Usage }

export type ChatMessage = { role: 'user' | 'assistant'; text: string }

export type ChatEvent = { type: 'delta'; text: string } | { type: 'tool'; name: string } | { type: 'done'; result: LlmResult<string> }

export interface JsonRequest<T> {
  task: AiTask
  system: string
  prompt: string
  schema: z.ZodType<T>
  signal?: AbortSignal
  /** Lets a `research` call use the built-in WebSearch and WebFetch tools; ignored on every other task. */
  web?: { maxUses: number }
}

export interface ChatRequest {
  task: 'tutor'
  system: string
  messages: ChatMessage[]
  tools: ToolDef[]
  signal?: AbortSignal
}

export interface LlmPort {
  json<T>(req: JsonRequest<T>): Promise<LlmResult<T>>
  chat(req: ChatRequest): AsyncIterable<ChatEvent>
}
