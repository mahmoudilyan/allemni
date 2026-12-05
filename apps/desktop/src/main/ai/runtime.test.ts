import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { describe, expect, it } from 'vitest'
import { fakeLlmFromFixture, sdkExecutablePath } from './runtime'

describe('sdkExecutablePath', () => {
  const resolve = (id: string) => `/Applications/Allemni.app/Contents/Resources/app.asar/node_modules/${id}`

  it('is left to the SDK in development', () => {
    expect(sdkExecutablePath({ isPackaged: false, resolve, platform: 'darwin', arch: 'arm64' })).toBeUndefined()
  })

  it('points at the unpacked native binary when packaged', () => {
    expect(sdkExecutablePath({ isPackaged: true, resolve, platform: 'darwin', arch: 'arm64' })).toBe(
      '/Applications/Allemni.app/Contents/Resources/app.asar.unpacked/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude',
    )
  })
})

describe('fakeLlmFromFixture', () => {
  it('answers each JSON call with the first fixture value its schema accepts', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'allemni-fake-ai-'))
    const file = join(dir, 'fake-ai.json')
    await writeFile(file, JSON.stringify({ json: { generate: [{ text: 'hi' }, { n: 1 }] }, chat: 'Merhaba!' }))
    const llm = await fakeLlmFromFixture(file)

    const n = await llm.json({ task: 'generate', system: '', prompt: '', schema: z.object({ n: z.number() }) })
    expect(n).toMatchObject({ ok: true, value: { n: 1 } })
    const none = await llm.json({ task: 'grade', system: '', prompt: '', schema: z.object({ n: z.number() }) })
    expect(none).toMatchObject({ ok: false, error: 'unavailable' })
    const events = []
    for await (const e of llm.chat({ task: 'tutor', system: '', messages: [], tools: [] })) events.push(e)
    expect(events[0]).toEqual({ type: 'delta', text: 'Merhaba!' })
  })

  it('a value listed in `when` serves only prompts that contain its text', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'allemni-fake-ai-'))
    const file = join(dir, 'fake-ai.json')
    await writeFile(file, JSON.stringify({ json: { research: [{ n: 1 }, { n: 2 }] }, when: { research: ['CEFR', 'stages'] } }))
    const llm = await fakeLlmFromFixture(file)
    const schema = z.object({ n: z.number() })

    expect(await llm.json({ task: 'research', system: 'the stages basics, core', prompt: '', schema })).toMatchObject({ ok: true, value: { n: 2 } })
    expect(await llm.json({ task: 'research', system: '', prompt: 'on the CEFR levels', schema })).toMatchObject({ ok: true, value: { n: 1 } })
    expect(await llm.json({ task: 'research', system: 'neither', prompt: '', schema })).toMatchObject({ ok: false, error: 'unavailable' })
  })

  it('with a delay, waits before each answer and is aborted by the signal', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'allemni-fake-ai-'))
    const file = join(dir, 'fake-ai.json')
    await writeFile(file, JSON.stringify({ json: { grade: [{ ok: true }] } }))
    const llm = await fakeLlmFromFixture(file, { delayMs: 60 })
    const schema = z.object({ ok: z.boolean() })

    const started = Date.now()
    expect(await llm.json({ task: 'grade', system: '', prompt: '', schema })).toMatchObject({ ok: true })
    expect(Date.now() - started).toBeGreaterThanOrEqual(50)

    const ac = new AbortController()
    const pending = llm.json({ task: 'grade', system: '', prompt: '', schema, signal: ac.signal })
    ac.abort()
    expect(await pending).toEqual({ ok: false, error: 'aborted' })
  })
})
