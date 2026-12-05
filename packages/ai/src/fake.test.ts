import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { FakeLlm } from './fake'
import type { ChatEvent } from './port'

const Explanation = z.object({ text: z.string() }).strict()

async function collect(events: AsyncIterable<ChatEvent>): Promise<ChatEvent[]> {
  const out: ChatEvent[] = []
  for await (const e of events) out.push(e)
  return out
}

describe('FakeLlm.json', () => {
  it('returns its scripted value and records the system prompt', async () => {
    const llm = new FakeLlm({ json: () => ({ text: 'merhaba = hello' }) })
    const r = await llm.json({ task: 'generate', system: 'SYS', prompt: 'P', schema: Explanation })
    expect(r).toMatchObject({ ok: true, value: { text: 'merhaba = hello' } })
    expect(llm.calls).toHaveLength(1)
    expect(llm.calls[0]).toMatchObject({ kind: 'json', task: 'generate', system: 'SYS' })
  })

  it('returns a scripted error code as a failed result', async () => {
    const llm = new FakeLlm({ json: () => 'budget_exceeded' })
    const r = await llm.json({ task: 'grade', system: 'S', prompt: 'P', schema: Explanation })
    expect(r).toMatchObject({ ok: false, error: 'budget_exceeded' })
  })

  it('rejects a scripted value that fails the schema as invalid_output', async () => {
    const llm = new FakeLlm({ json: () => ({ text: 'x', extra: 1 }) })
    const r = await llm.json({ task: 'generate', system: 'S', prompt: 'P', schema: Explanation })
    expect(r).toMatchObject({ ok: false, error: 'invalid_output' })
  })

  it('is not_configured when no json script is given', async () => {
    const r = await new FakeLlm({}).json({ task: 'generate', system: 'S', prompt: 'P', schema: Explanation })
    expect(r).toMatchObject({ ok: false, error: 'not_configured' })
  })

  it('returns aborted for an already aborted signal', async () => {
    const llm = new FakeLlm({ json: () => ({ text: 'x' }) })
    const r = await llm.json({ task: 'generate', system: 'S', prompt: 'P', schema: Explanation, signal: AbortSignal.abort() })
    expect(r).toMatchObject({ ok: false, error: 'aborted' })
  })
})

describe('FakeLlm.chat', () => {
  it('streams the scripted reply then one done event, and records the call', async () => {
    const llm = new FakeLlm({ chat: () => 'Merhaba!' })
    const events = await collect(
      llm.chat({ task: 'tutor', system: 'TUTOR', messages: [{ role: 'user', text: 'selam' }], tools: [] }),
    )
    expect(events.filter((e) => e.type === 'delta').map((e) => e.type === 'delta' && e.text).join('')).toBe('Merhaba!')
    expect(events.at(-1)).toMatchObject({ type: 'done', result: { ok: true, value: 'Merhaba!' } })
    expect(llm.calls[0]).toMatchObject({ kind: 'chat', task: 'tutor', system: 'TUTOR' })
  })

  it('ends with a failed done event for a scripted error code', async () => {
    const llm = new FakeLlm({ chat: () => 'rate_limited' })
    const events = await collect(llm.chat({ task: 'tutor', system: 'S', messages: [], tools: [] }))
    expect(events).toEqual([{ type: 'done', result: { ok: false, error: 'rate_limited' } }])
  })
})
