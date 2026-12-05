import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'

// Plan 13: the learner reads "Guru", or the Guru's name, never "tutor". Keys (ids such as `tutorMemory`) may keep the word.
const MESSAGES = path.resolve(__dirname, '../../messages')

/** Message values that may still say "tutor", each with the reason. None today. */
const ALLOWED: Record<string, string> = {}

function flatten(value: unknown, prefix: string, out: Map<string, string>): Map<string, string> {
  if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}.${k}` : k, out)
  } else if (typeof value === 'string') {
    out.set(prefix, value)
  }
  return out
}

function catalog(locale: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const file of readdirSync(path.join(MESSAGES, locale)).filter((f) => f.endsWith('.json'))) {
    const json: unknown = JSON.parse(readFileSync(path.join(MESSAGES, locale, file), 'utf8'))
    flatten(json, path.basename(file, '.json'), out)
  }
  return out
}

describe('no "tutor" in what the learner reads', () => {
  test('no English message value says "tutor"', () => {
    const offenders = [...catalog('en')].filter(([key, value]) => /tutor/i.test(value) && !(key in ALLOWED))
    expect(offenders).toEqual([])
  })

  test('where English says Guru, Arabic does not say معلّم (teacher)', () => {
    const ar = catalog('ar')
    const offenders = [...catalog('en')]
      .filter(([, value]) => /guru/i.test(value))
      .map(([key]) => [key, ar.get(key) ?? ''] as const)
      .filter(([, value]) => /معل[ّ]?م/u.test(value))
    expect(offenders).toEqual([])
  })
})
