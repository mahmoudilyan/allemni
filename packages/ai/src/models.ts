import type { AiTask } from './port'

export const MODEL_FOR = {
  tutor: 'claude-sonnet-5-5',
  validate: 'claude-sonnet-5-5',
  research: 'claude-sonnet-5-5',
  plan: 'claude-sonnet-5-5',
  generate: 'claude-haiku-5-5',
  grade: 'claude-haiku-5-5',
  extract: 'claude-haiku-5-5',
  summarize: 'claude-haiku-5-5',
} as const satisfies Record<AiTask, string>

export type ModelId = (typeof MODEL_FOR)[AiTask]

/**
 * List prices in USD per million tokens, for estimates only (the real cost comes from the SDK's `total_cost_usd`).
 * Source: the `claude-api` skill's "Current Models" table (cached 2026-11-03), read 2026-11-15:
 * Claude Sonnet 5.5 $2 in / $10 out, Claude Haiku 5.5 $0.10 in / $0.50 out (prompts up to 100K tokens).
 */
export const PRICE_USD_PER_MTOK: Record<ModelId, { input: number; output: number }> = {
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
}

/** One web search: $10 per 1,000 searches (same skill, `shared/managed-agents-core.md`), read 2026-11-15. */
export const WEB_SEARCH_USD = 0.01
