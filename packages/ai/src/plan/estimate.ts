import type { PlanKind } from '@allemni/core'
import { MODEL_FOR, PRICE_USD_PER_MTOK, WEB_SEARCH_USD } from '../models'
import type { AiTask } from '../port'
import { WEB_MAX_USES } from './pipeline'

/**
 * Token budgets per call: rough sizes of the prompts and answers, checked against live runs on 2026-11-15
 * (a 26-topic Turkish A1 critic call: 7.2k in / 6.7k out, $0.12; a Spanish draft: $0.31 before its critic).
 */
export const PLAN_TOKENS = {
  /** What each Agent SDK call adds beyond the prompt: its own system prompt, tool definitions and correction turns. */
  callOverheadInput: 20_000,
  research: { input: 6_000, output: 2_000 },
  /** Pages fetched and search results read back into the research call, when every web use is spent. */
  webInput: 30_000,
  languageRung: { input: 4_000, output: 9_000 },
  topicRung: { input: 3_000, output: 5_000 },
  /** The critic reads the rung's prompt and output and answers a verdict per topic: about 250 tokens a topic. */
  criticOutput: { language: 7_000, topic: 4_000 },
  /** A repair writes a third of a rung at most. */
  repairShare: 1 / 3,
} as const

/** Output tokens per second, slow and fast, and the seconds one web use adds at most. */
const RATE = { fast: 80, slow: 40, webSeconds: 15 } as const

export interface PlanEstimate {
  usd: { low: number; high: number }
  minutes: { low: number; high: number }
  /** Calls at the high end: 1 research, then per rung a write, a critic and a repair. */
  calls: number
}

/** One call's list-price cost, the SDK's overhead included. */
export function planCallUsd(task: AiTask, input: number, output: number): number {
  const price = PRICE_USD_PER_MTOK[MODEL_FOR[task]]
  return ((input + PLAN_TOKENS.callOverheadInput) * price.input + output * price.output) / 1_000_000
}
const usd = planCallUsd

const round = (n: number) => Math.round(n * 1000) / 1000

/**
 * What writing `rungs` levels should cost and take, before any call. `low`: no repair and no web search.
 * `high`: a repair on every rung and every web use spent.
 */
export function estimatePlan(a: { kind: PlanKind; rungs: number; web: boolean }): PlanEstimate {
  const rung = a.kind === 'language' ? PLAN_TOKENS.languageRung : PLAN_TOKENS.topicRung
  const critic = { input: rung.input + rung.output, output: PLAN_TOKENS.criticOutput[a.kind] }
  const repair = { input: rung.input + rung.output, output: Math.round(rung.output * PLAN_TOKENS.repairShare) }
  const research = PLAN_TOKENS.research

  const base = usd('research', research.input, research.output) + a.rungs * (usd('plan', rung.input, rung.output) + usd('validate', critic.input, critic.output))
  const web = a.web ? WEB_MAX_USES * WEB_SEARCH_USD + (PLAN_TOKENS.webInput * PRICE_USD_PER_MTOK[MODEL_FOR.research].input) / 1_000_000 : 0
  const high = base + a.rungs * usd('plan', repair.input, repair.output) + web

  const outLow = research.output + a.rungs * (rung.output + critic.output)
  const outHigh = outLow + a.rungs * repair.output
  const secondsLow = outLow / RATE.fast
  const secondsHigh = outHigh / RATE.slow + (a.web ? WEB_MAX_USES * RATE.webSeconds : 0)

  return {
    usd: { low: round(base), high: round(high) },
    minutes: { low: Math.max(1, Math.round(secondsLow / 60)), high: Math.max(1, Math.ceil(secondsHigh / 60)) },
    calls: 1 + 3 * a.rungs,
  }
}
