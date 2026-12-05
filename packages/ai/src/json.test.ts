import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { parseJsonOutput } from './json'

const Schema = z.object({ answer: z.string(), confidence: z.number() }).strict()

describe('parseJsonOutput', () => {
  it('accepts raw JSON', () => {
    expect(parseJsonOutput('{"answer":"ev","confidence":0.9}', Schema)).toEqual({
      ok: true,
      value: { answer: 'ev', confidence: 0.9 },
    })
  })

  it('accepts a ```json fenced block', () => {
    const raw = '```json\n{"answer":"ev","confidence":0.9}\n```\n'
    expect(parseJsonOutput(raw, Schema)).toEqual({ ok: true, value: { answer: 'ev', confidence: 0.9 } })
  })

  it('rejects extra keys on strict schemas', () => {
    const r = parseJsonOutput('{"answer":"ev","confidence":0.9,"mastered":true}', Schema)
    expect(r.ok).toBe(false)
  })

  it('rejects empty and whitespace-only output', () => {
    expect(parseJsonOutput('', Schema).ok).toBe(false)
    expect(parseJsonOutput('  \n', Schema).ok).toBe(false)
  })

  it('rejects text that is not JSON with an issue', () => {
    const r = parseJsonOutput('Sure! Here is your answer.', Schema)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.issues.length).toBeGreaterThan(0)
  })
})
