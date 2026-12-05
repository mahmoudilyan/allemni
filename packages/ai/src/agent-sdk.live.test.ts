import { query, type Query, type SDKMessage, type SDKSystemMessage } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { AgentSdkLlm } from './agent-sdk'
import type { AiTask, ChatEvent, LlmResult } from './port'

const live = process.env.ALLEMNI_LIVE_AI === '1' && Boolean(process.env.ANTHROPIC_API_KEY)

function recordingQuery(seen: SDKMessage[]): typeof query {
  return ((params: Parameters<typeof query>[0]) => {
    const inner = query(params)
    return (async function* () {
      for await (const m of inner) {
        seen.push(m)
        yield m
      }
    })() as unknown as Query
  }) as typeof query
}

function setup() {
  const seen: SDKMessage[] = []
  const records: { task: AiTask; result: LlmResult<unknown> }[] = []
  const llm = new AgentSdkLlm({
    auth: { mode: 'api_key', apiKey: process.env.ANTHROPIC_API_KEY ?? '' },
    ledger: {
      spentToday: async () => 0,
      budgetUsd: async () => 1,
      record: async (task, result) => {
        records.push({ task, result })
      },
    },
    query: recordingQuery(seen),
  })
  return { llm, seen, records }
}

function initTools(seen: SDKMessage[]): string[] {
  return seen.filter((m): m is SDKSystemMessage => m.type === 'system' && m.subtype === 'init').flatMap((m) => m.tools)
}

describe.skipIf(!live)('AgentSdkLlm live smoke (ALLEMNI_LIVE_AI=1)', () => {
  it('answers a JSON call with only allemni tools available', async () => {
    const { llm, seen } = setup()
    const r = await llm.json({
      task: 'generate',
      system: 'You translate single Turkish words to English.',
      prompt: 'Translate "ev". Answer with the JSON object only.',
      schema: z.object({ english: z.string() }),
    })
    console.log('json', JSON.stringify(r))
    expect(r.ok).toBe(true)
    expect(initTools(seen).every((t) => t.startsWith('mcp__allemni__'))).toBe(true)
  }, 120_000)

  it('streams a chat reply that calls a tool', async () => {
    const { llm, seen } = setup()
    const events: ChatEvent[] = []
    for await (const e of llm.chat({
      task: 'tutor',
      system: 'You are a Turkish tutor. Always call lookup_word once before answering.',
      messages: [{ role: 'user', text: 'What does "kedi" mean?' }],
      tools: [
        {
          name: 'lookup_word',
          description: 'Look up a Turkish word',
          input: { word: z.string() },
          run: async () => 'kedi = cat',
        },
      ],
    }))
      events.push(e)
    const done = events.at(-1)
    console.log('chat', JSON.stringify(done))
    expect(done).toMatchObject({ type: 'done', result: { ok: true } })
    expect(events.some((e) => e.type === 'tool' && e.name === 'lookup_word')).toBe(true)
    const tools = initTools(seen)
    expect(tools).toContain('mcp__allemni__lookup_word')
    expect(tools.every((t) => t.startsWith('mcp__allemni__'))).toBe(true)
  }, 120_000)

  it('a research call with the web may use WebSearch and WebFetch, and reports what it fetched', async () => {
    const { llm, seen, records } = setup()
    const r = await llm.json({
      task: 'research',
      system: 'You find sources. Open the page you cite with WebFetch before answering.',
      prompt: 'Find the Council of Europe page for the CEFR Companion Volume. Answer with the JSON object only.',
      schema: z.object({ title: z.string(), url: z.string() }),
      web: { maxUses: 3 },
    })
    console.log('research', JSON.stringify(r), 'cost', records.at(-1)?.result.usage?.costUsd)
    expect(r.ok).toBe(true)
    expect(r.ok && Array.isArray(r.fetched)).toBe(true)
    const tools = initTools(seen)
    expect(tools).toEqual(expect.arrayContaining(['WebSearch', 'WebFetch']))
    expect(tools.every((t) => t.startsWith('mcp__allemni__') || t === 'WebSearch' || t === 'WebFetch')).toBe(true)
  }, 300_000)
})
