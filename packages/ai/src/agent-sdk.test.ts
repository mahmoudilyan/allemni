import type { Options, SDKMessage, query } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { AgentSdkLlm, sdkTool } from './agent-sdk'
import { MODEL_FOR } from './models'
import type { AiTask, ChatEvent, LlmResult } from './port'
import type { ToolDef } from './tools'

const Answer = z.object({ answer: z.string() }).strict()

type Script = (options: Options, call: number) => SDKMessage[]

function fakeQuery(script: Script) {
  const calls: Options[] = []
  const fn = (params: { prompt: unknown; options?: Options }) => {
    const options = params.options ?? {}
    calls.push(options)
    const messages = script(options, calls.length)
    return (async function* () {
      for (const m of messages) {
        if (options.abortController?.signal.aborted) throw new Error('Claude Code process aborted by user')
        yield m
      }
    })()
  }
  return { query: fn as unknown as typeof query, calls }
}

function callAt(calls: Options[], i: number): Options {
  const c = calls[i]
  if (!c) throw new Error(`no query call ${i}`)
  return c
}

function result(structured: unknown, extra: Record<string, unknown> = {}): SDKMessage {
  return {
    type: 'result',
    subtype: 'success',
    is_error: false,
    result: 'Merhaba!',
    total_cost_usd: 0.01,
    modelUsage: {
      'claude-haiku-5-5': { inputTokens: 100, outputTokens: 20, costUSD: 0.01 },
    },
    structured_output: structured,
    ...extra,
  } as unknown as SDKMessage
}

function assistant(content: unknown[], error?: string): SDKMessage {
  return {
    type: 'assistant',
    message: { content },
    parent_tool_use_id: null,
    error,
  } as unknown as SDKMessage
}

function textDelta(text: string): SDKMessage {
  return {
    type: 'stream_event',
    event: {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text },
    },
    parent_tool_use_id: null,
  } as unknown as SDKMessage
}

function ledger(spent = 0, budget = 1) {
  const records: { task: AiTask; result: LlmResult<unknown> }[] = []
  return {
    records,
    spentToday: async () => spent,
    budgetUsd: async () => budget,
    record: async (task: AiTask, r: LlmResult<unknown>) => {
      records.push({ task, result: r })
    },
  }
}

function llm(
  script: Script,
  opts: {
    spent?: number
    budget?: number
    auth?: 'api_key' | 'claude_code'
  } = {},
) {
  const fake = fakeQuery(script)
  const l = ledger(opts.spent, opts.budget)
  const auth =
    opts.auth === 'claude_code' ? ({ mode: 'claude_code', executablePath: '/Users/me/.local/bin/claude' } as const) : ({ mode: 'api_key', apiKey: 'sk-test' } as const)
  return {
    llm: new AgentSdkLlm({
      auth,
      ledger: l,
      query: fake.query,
      executablePath: '/bin/claude',
    }),
    calls: fake.calls,
    ledger: l,
  }
}

async function collect(events: AsyncIterable<ChatEvent>): Promise<ChatEvent[]> {
  const out: ChatEvent[] = []
  for await (const e of events) out.push(e)
  return out
}

const jsonReq = {
  task: 'generate',
  system: 'SYS',
  prompt: 'P',
  schema: Answer,
} as const

afterEach(() => vi.unstubAllEnvs())

describe('AgentSdkLlm.json options', () => {
  it('passes the locked-down SDK options, the task model and a draft-7 schema', async () => {
    const t = llm(() => [result({ answer: 'ev' })])
    await t.llm.json(jsonReq)
    const o = callAt(t.calls, 0)
    expect(o).toMatchObject({
      settingSources: [],
      strictMcpConfig: true,
      skills: [],
      permissionMode: 'dontAsk',
      allowedTools: ['mcp__allemni__*'],
      // One answer, plus room for the SDK to correct a structured output that missed the schema.
      maxTurns: 3,
      model: MODEL_FOR.generate,
      systemPrompt: 'SYS',
      pathToClaudeCodeExecutable: '/bin/claude',
    })
    expect(o.disallowedTools).toEqual(expect.arrayContaining(['Bash', 'Read', 'Write', 'WebFetch']))
    expect(o.env?.CLAUDE_CODE_DISABLE_AUTO_MEMORY).toBe('1')
    expect(o.outputFormat?.type).toBe('json_schema')
    expect(o.outputFormat?.schema).toMatchObject({
      $schema: 'http://json-schema.org/draft-07/schema#',
      type: 'object',
      properties: { answer: { type: 'string' } },
    })
  })

  it('sets ANTHROPIC_API_KEY in api_key mode', async () => {
    const t = llm(() => [result({ answer: 'ev' })])
    await t.llm.json(jsonReq)
    expect(callAt(t.calls, 0).env?.ANTHROPIC_API_KEY).toBe('sk-test')
  })

  it('in claude_code mode runs the learner’s own claude and removes any inherited ANTHROPIC_API_KEY', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-from-shell')
    const t = llm(() => [result({ answer: 'ev' })], { auth: 'claude_code' })
    await t.llm.json(jsonReq)
    expect(callAt(t.calls, 0).env).not.toHaveProperty('ANTHROPIC_API_KEY')
    expect(callAt(t.calls, 0).pathToClaudeCodeExecutable).toBe('/Users/me/.local/bin/claude')
  })

  it('a claude that is not signed in is auth_failed, not unavailable', async () => {
    const t = llm(() => [result(undefined, { is_error: true, result: 'Invalid API key · Please run /login' })], { auth: 'claude_code' })
    expect(await t.llm.json(jsonReq)).toMatchObject({ ok: false, error: 'auth_failed' })
    const thrown = llm(
      () => {
        throw new Error('Claude Code process exited with code 1: Not logged in · Please run /login')
      },
      { auth: 'claude_code' },
    )
    expect(await thrown.llm.json(jsonReq)).toMatchObject({ ok: false, error: 'auth_failed' })
  })
})

describe('AgentSdkLlm.json results', () => {
  it('returns the structured output with usage from modelUsage and total_cost_usd', async () => {
    const t = llm(() => [result({ answer: 'ev' })])
    const r = await t.llm.json(jsonReq)
    expect(r).toEqual({
      ok: true,
      value: { answer: 'ev' },
      usage: {
        inputTokens: 100,
        outputTokens: 20,
        costUsd: 0.01,
        model: MODEL_FOR.generate,
      },
    })
  })

  it('retries once at low effort when the output is empty, then succeeds with summed usage', async () => {
    const t = llm((_, call) => [result(call === 1 ? undefined : { answer: 'ev' })])
    const r = await t.llm.json(jsonReq)
    expect(t.calls).toHaveLength(2)
    expect(callAt(t.calls, 0).effort).toBeUndefined()
    expect(callAt(t.calls, 1).effort).toBe('low')
    expect(r).toMatchObject({
      ok: true,
      value: { answer: 'ev' },
      usage: { inputTokens: 200, costUsd: 0.02 },
    })
  })

  it('is invalid_output after exactly two invalid attempts', async () => {
    const t = llm(() => [result({ answer: 1, extra: true })])
    const r = await t.llm.json(jsonReq)
    expect(t.calls).toHaveLength(2)
    expect(r).toMatchObject({
      ok: false,
      error: 'invalid_output',
      usage: { costUsd: 0.02 },
    })
  })

  it('treats a structured-output retry exhaustion as invalid and retries', async () => {
    const t = llm((_, call) => [
      call === 1
        ? result(undefined, {
            subtype: 'error_max_structured_output_retries',
            is_error: true,
          })
        : result({ answer: 'ev' }),
    ])
    const r = await t.llm.json(jsonReq)
    expect(t.calls).toHaveLength(2)
    expect(r).toMatchObject({ ok: true, value: { answer: 'ev' } })
  })

  it('maps an authentication_failed assistant error to auth_failed without retrying', async () => {
    const t = llm(() => [
      assistant([{ type: 'text', text: 'Invalid API key' }], 'authentication_failed'),
      result(undefined, { is_error: true }),
    ])
    const r = await t.llm.json(jsonReq)
    expect(r).toMatchObject({ ok: false, error: 'auth_failed' })
    expect(t.calls).toHaveLength(1)
  })

  it('maps a rate_limit assistant error to rate_limited', async () => {
    const t = llm(() => [assistant([], 'rate_limit'), result(undefined, { is_error: true })])
    expect(await t.llm.json(jsonReq)).toMatchObject({
      ok: false,
      error: 'rate_limited',
    })
  })

  it('returns aborted when the signal fires mid-call', async () => {
    const controller = new AbortController()
    const t = llm(() => {
      controller.abort()
      return [result({ answer: 'ev' })]
    })
    const r = await t.llm.json({ ...jsonReq, signal: controller.signal })
    expect(r).toMatchObject({ ok: false, error: 'aborted' })
  })

  it('a run that hits the turn limit is invalid output, retried once at low effort, with the reason kept', async () => {
    const t = llm((_o, n) => {
      if (n === 1) throw new Error('Claude Code returned an error result: Reached maximum number of turns (3)')
      return [result({ answer: 'ev' })]
    })
    expect(await t.llm.json(jsonReq)).toMatchObject({ ok: true, value: { answer: 'ev' } })
    expect(t.calls).toHaveLength(2)
    expect(callAt(t.calls, 1).effort).toBe('low')
    const u = llm(() => {
      throw new Error('Claude Code returned an error result: Reached maximum number of turns (3)')
    })
    expect(await u.llm.json(jsonReq)).toMatchObject({ ok: false, error: 'invalid_output', detail: expect.stringContaining('maximum number of turns') })
  })

  it('is unavailable when the SDK throws for another reason', async () => {
    const t = llm(() => {
      throw new Error('spawn ENOENT')
    })
    expect(await t.llm.json(jsonReq)).toMatchObject({
      ok: false,
      error: 'unavailable',
      detail: 'spawn ENOENT',
    })
  })

  it('returns budget_exceeded without calling query when today is spent', async () => {
    const t = llm(() => [result({ answer: 'ev' })], { spent: 1, budget: 1 })
    expect(await t.llm.json(jsonReq)).toMatchObject({
      ok: false,
      error: 'budget_exceeded',
    })
    expect(t.calls).toHaveLength(0)
  })

  it('records exactly once per public call, failures included', async () => {
    const ok = llm(() => [result({ answer: 'ev' })])
    await ok.llm.json(jsonReq)
    const retried = llm(() => [result(undefined)])
    await retried.llm.json(jsonReq)
    const broke = llm(() => [result({ answer: 'ev' })], { spent: 2 })
    await broke.llm.json(jsonReq)
    expect(ok.ledger.records).toHaveLength(1)
    expect(retried.ledger.records).toEqual([
      {
        task: 'generate',
        result: expect.objectContaining({ error: 'invalid_output' }),
      },
    ])
    expect(broke.ledger.records).toEqual([
      {
        task: 'generate',
        result: expect.objectContaining({ error: 'budget_exceeded' }),
      },
    ])
  })
})

const lookup: ToolDef = {
  name: 'lookup_word',
  description: 'Look up a word',
  input: { word: z.string() },
  run: async (input) => `meaning of ${(input as { word: string }).word}`,
}

const chatReq = {
  task: 'tutor',
  system: 'TUTOR',
  messages: [
    { role: 'user', text: 'selam' },
    { role: 'assistant', text: 'Merhaba!' },
    { role: 'user', text: 'nasılsın' },
  ],
  tools: [lookup],
} as const

describe('AgentSdkLlm.chat', () => {
  it('streams text deltas and tool events, then one done with the final text', async () => {
    const t = llm(() => [
      textDelta('İyi'),
      assistant([
        {
          type: 'tool_use',
          id: 't1',
          name: 'mcp__allemni__lookup_word',
          input: { word: 'iyi' },
        },
      ]),
      textDelta('yim!'),
      result(undefined, { result: 'İyiyim!' }),
    ])
    const events = await collect(
      t.llm.chat({
        ...chatReq,
        messages: [...chatReq.messages],
        tools: [...chatReq.tools],
      }),
    )
    expect(events).toEqual([
      { type: 'delta', text: 'İyi' },
      { type: 'tool', name: 'lookup_word' },
      { type: 'delta', text: 'yim!' },
      {
        type: 'done',
        result: {
          ok: true,
          value: 'İyiyim!',
          usage: {
            inputTokens: 100,
            outputTokens: 20,
            costUsd: 0.01,
            model: MODEL_FOR.tutor,
          },
        },
      },
    ])
    expect(t.ledger.records).toHaveLength(1)
  })

  it('runs with partial messages, 4 turns, the tutor model and a allemni MCP server', async () => {
    const t = llm(() => [result(undefined)])
    await collect(
      t.llm.chat({
        ...chatReq,
        messages: [...chatReq.messages],
        tools: [...chatReq.tools],
      }),
    )
    const o = callAt(t.calls, 0)
    expect(o).toMatchObject({
      includePartialMessages: true,
      maxTurns: 4,
      model: MODEL_FOR.tutor,
      systemPrompt: 'TUTOR',
      allowedTools: ['mcp__allemni__*'],
      permissionMode: 'dontAsk',
    })
    expect(o.outputFormat).toBeUndefined()
    expect(o.mcpServers?.allemni).toMatchObject({
      type: 'sdk',
      name: 'allemni',
    })
  })

  it('ends with a failed done and no query when over budget', async () => {
    const t = llm(() => [result(undefined)], { spent: 5 })
    const events = await collect(t.llm.chat({ ...chatReq, messages: [...chatReq.messages], tools: [] }))
    expect(events).toEqual([{ type: 'done', result: { ok: false, error: 'budget_exceeded' } }])
    expect(t.calls).toHaveLength(0)
    expect(t.ledger.records).toHaveLength(1)
  })

  it('ends with auth_failed when the assistant reports it', async () => {
    const t = llm(() => [assistant([], 'authentication_failed'), result(undefined, { is_error: true })])
    const events = await collect(t.llm.chat({ ...chatReq, messages: [...chatReq.messages], tools: [] }))
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      result: { ok: false, error: 'auth_failed' },
    })
  })
})

describe('sdkTool', () => {
  it('wraps a run result as MCP text content', async () => {
    const r = await sdkTool(lookup).handler({ word: 'ev' } as never, {})
    expect(r).toEqual({ content: [{ type: 'text', text: 'meaning of ev' }] })
  })

  it('turns a thrown error into a tool error result instead of crashing', async () => {
    const broken: ToolDef = {
      ...lookup,
      run: async () => Promise.reject(new Error('db closed')),
    }
    const r = await sdkTool(broken).handler({ word: 'ev' } as never, {})
    expect(r).toEqual({
      content: [{ type: 'text', text: 'Error: db closed' }],
      isError: true,
    })
  })
})

function toolUse(id: string, name: string, input: Record<string, unknown>): SDKMessage {
  return assistant([{ type: 'tool_use', id, name, input }])
}

function toolResult(id: string, isError = false, structured?: unknown): SDKMessage {
  return {
    type: 'user',
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'page text', is_error: isError }] },
    parent_tool_use_id: null,
    ...(structured === undefined ? {} : { tool_use_result: structured }),
  } as unknown as SDKMessage
}

const researchReq = { task: 'research', system: 'SYS', prompt: 'P', schema: Answer, web: { maxUses: 6 } } as const

describe('AgentSdkLlm web tools', () => {
  it('a research request with web allows WebSearch and WebFetch and disallows every other built-in', async () => {
    const t = llm(() => [result({ answer: 'ev' })])
    await t.llm.json(researchReq)
    const o = callAt(t.calls, 0)
    expect(o.allowedTools).toEqual(expect.arrayContaining(['WebSearch', 'WebFetch']))
    expect(o.disallowedTools).not.toContain('WebSearch')
    expect(o.disallowedTools).not.toContain('WebFetch')
    expect(o.disallowedTools).toEqual(expect.arrayContaining(['Bash', 'Read', 'Write', 'Edit', 'Agent']))
    expect(o.maxTurns).toBe(9)
    expect(o.model).toBe(MODEL_FOR.research)
  })

  it('a generate request with web set has exactly the options it has without', async () => {
    const a = llm(() => [result({ answer: 'ev' })])
    await a.llm.json({ ...jsonReq, web: { maxUses: 6 } })
    const b = llm(() => [result({ answer: 'ev' })])
    await b.llm.json(jsonReq)
    const strip = (o: Options) => ({ ...o, abortController: undefined, outputFormat: undefined, env: undefined })
    expect(strip(callAt(a.calls, 0))).toEqual(strip(callAt(b.calls, 0)))
    expect(callAt(a.calls, 0).disallowedTools).toContain('WebFetch')
    expect(callAt(a.calls, 0).maxTurns).toBe(3)
  })

  it('a research request without web keeps every built-in disallowed', async () => {
    const t = llm(() => [result({ answer: 'ev' })])
    await t.llm.json({ ...researchReq, web: undefined })
    expect(callAt(t.calls, 0).disallowedTools).toEqual(expect.arrayContaining(['WebSearch', 'WebFetch']))
    expect(callAt(t.calls, 0).allowedTools).toEqual(['mcp__allemni__*'])
  })

  it('records the URLs WebFetch fetched without error, unique and in order', async () => {
    const t = llm(() => [
      toolUse('s1', 'WebSearch', { query: 'CEFR' }),
      toolResult('s1'),
      toolUse('f1', 'WebFetch', { url: 'https://a.example/cefr', prompt: 'x' }),
      toolResult('f1'),
      toolUse('f2', 'WebFetch', { url: 'https://b.example/broken', prompt: 'x' }),
      toolResult('f2', true),
      toolUse('f3', 'WebFetch', { url: 'https://a.example/cefr', prompt: 'x' }),
      toolResult('f3'),
      toolUse('f4', 'WebFetch', { url: 'https://c.example/404', prompt: 'x' }),
      toolResult('f4', false, { code: 404, url: 'https://c.example/404' }),
      toolUse('f5', 'WebFetch', { url: 'https://d.example/never-answered', prompt: 'x' }),
      toolUse('f6', 'WebFetch', { url: 'https://e.example/detached', prompt: 'x' }),
      toolResult('f6', false, { detachedToolCall: true }),
      result({ answer: 'ev' }),
    ])
    const r = await t.llm.json(researchReq)
    expect(r).toMatchObject({ ok: true, fetched: ['https://a.example/cefr'] })
  })

  it('a model claiming it fetched something in its text changes nothing', async () => {
    const t = llm(() => [assistant([{ type: 'text', text: 'I fetched and checked https://a.example/cefr' }]), result({ answer: 'checked' })])
    const r = await t.llm.json(researchReq)
    expect(r).toMatchObject({ ok: true, fetched: [] })
  })

  it('a non-research request carries no fetched field', async () => {
    const t = llm(() => [result({ answer: 'ev' })])
    const r = await t.llm.json(jsonReq)
    expect(r).not.toHaveProperty('fetched')
  })

  it('chat never allows web tools', async () => {
    const t = llm(() => [result(undefined)])
    await collect(t.llm.chat({ task: 'tutor', system: 'S', messages: [{ role: 'user', text: 'hi' }], tools: [] }))
    const o = callAt(t.calls, 0)
    expect(o.disallowedTools).toEqual(expect.arrayContaining(['WebSearch', 'WebFetch']))
    expect(o.allowedTools).toEqual(['mcp__allemni__*'])
  })
})
