import type { z } from 'zod'

const FENCED = /^```(?:json)?\s*\n([\s\S]*?)\n?```$/

export function parseJsonOutput<T>(
  raw: string,
  schema: z.ZodType<T>,
): { ok: true; value: T } | { ok: false; issues: string[] } {
  const trimmed = raw.trim()
  if (trimmed === '') return { ok: false, issues: ['empty output'] }
  const body = FENCED.exec(trimmed)?.[1] ?? trimmed
  let data: unknown
  try {
    data = JSON.parse(body)
  } catch (e) {
    return { ok: false, issues: [`not JSON: ${(e as Error).message}`] }
  }
  const parsed = schema.safeParse(data)
  if (parsed.success) return { ok: true, value: parsed.data }
  return { ok: false, issues: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`) }
}
