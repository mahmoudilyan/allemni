import { describe, expect, it } from 'vitest'
import { execRunner } from './proc'

describe('execRunner', () => {
  it('passes args literally, with no shell', async () => {
    const r = await execRunner('/bin/echo', ['$(touch /tmp/x)', '; ls', '-n'], { timeoutMs: 5_000 })
    expect(r).toEqual({ stdout: '$(touch /tmp/x) ; ls -n\n', stderr: '', code: 0 })
  })

  it('pipes input to stdin', async () => {
    const r = await execRunner('/bin/cat', [], { timeoutMs: 5_000, input: 'Merhaba ığüşöç' })
    expect(r.stdout).toBe('Merhaba ığüşöç')
  })

  it('returns the exit code instead of throwing', async () => {
    const r = await execRunner('/usr/bin/false', [], { timeoutMs: 5_000 })
    expect(r.code).toBe(1)
  })

  it('kills the process on timeout', async () => {
    const started = Date.now()
    const r = await execRunner('/bin/sleep', ['5'], { timeoutMs: 100 })
    expect(r.code).not.toBe(0)
    expect(Date.now() - started).toBeLessThan(2_000)
  })

  it('reports a missing program as a failed run', async () => {
    const r = await execRunner('/nonexistent/program', [], { timeoutMs: 1_000 })
    expect(r.code).not.toBe(0)
  })
})
