import { describe, expect, test } from 'vitest'
import { INPUT_SCHEMAS, METHODS, NodeMediaInput, PHONE_METHODS } from './index'

describe('journey media methods', () => {
  test('a lesson’s and a topic’s media are read on the Mac and the phone', () => {
    for (const m of ['getLessonMedia', 'getTopicMedia'] as const) {
      expect(METHODS).toContain(m)
      expect(PHONE_METHODS).toContain(m)
      expect(INPUT_SCHEMAS[m]).toBe(NodeMediaInput)
    }
  })

  test('they take one roadmap topic id', () => {
    expect(NodeMediaInput.safeParse({ nodeId: 'tr.a1.vocab_set.city-places' }).success).toBe(true)
    expect(NodeMediaInput.safeParse({ nodeId: '' }).success).toBe(false)
    expect(NodeMediaInput.safeParse({}).success).toBe(false)
  })
})
