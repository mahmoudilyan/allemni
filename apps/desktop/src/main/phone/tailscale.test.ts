import { describe, expect, it } from 'vitest'
import type { Runner, RunResult } from '../proc'
import { findTailscale, serveOff, serveOn, tailscaleStatus } from './tailscale'

const BIN = '/Applications/Tailscale.app/Contents/MacOS/Tailscale'

type Call = { cmd: string; args: string[]; timeoutMs: number }

function fakeRunner(result: Partial<RunResult>): { runner: Runner; calls: Call[] } {
  const calls: Call[] = []
  const runner: Runner = async (cmd, args, { timeoutMs }) => {
    calls.push({ cmd, args, timeoutMs })
    return { stdout: '', stderr: '', code: 0, ...result }
  }
  return { runner, calls }
}

const status = (o: unknown) => fakeRunner({ stdout: JSON.stringify(o) }).runner

describe('findTailscale', () => {
  it('prefers the app bundle, then Homebrew, then /usr/local', () => {
    expect(findTailscale(() => true)).toBe(BIN)
    expect(findTailscale((p) => p !== BIN)).toBe('/opt/homebrew/bin/tailscale')
    expect(findTailscale((p) => p === '/usr/local/bin/tailscale')).toBe('/usr/local/bin/tailscale')
    expect(findTailscale(() => false)).toBeNull()
  })
})

describe('tailscaleStatus', () => {
  it('reads a running node and drops the trailing dot of its DNS name', async () => {
    const { runner, calls } = fakeRunner({
      stdout: JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'mac.tail1234.ts.net.' } }),
    })
    expect(await tailscaleStatus(runner, BIN)).toEqual({ state: 'ok', dnsName: 'mac.tail1234.ts.net' })
    expect(calls).toEqual([{ cmd: BIN, args: ['status', '--json'], timeoutMs: 10_000 }])
  })

  it('reports a stopped backend as not running', async () => {
    const r = await tailscaleStatus(status({ BackendState: 'Stopped', Self: { DNSName: 'mac.tail1234.ts.net.' } }), BIN)
    expect(r).toEqual({ state: 'not_running', dnsName: null })
  })

  it('keeps running with a null name when Self has no DNSName', async () => {
    expect(await tailscaleStatus(status({ BackendState: 'Running', Self: {} }), BIN)).toEqual({ state: 'ok', dnsName: null })
    expect(await tailscaleStatus(status({ BackendState: 'Running', Self: { DNSName: '' } }), BIN)).toEqual({ state: 'ok', dnsName: null })
  })

  it('treats a failed run or unreadable output as not running', async () => {
    expect(await tailscaleStatus(fakeRunner({ code: 1, stderr: 'failed to connect to local tailscaled' }).runner, BIN)).toEqual({
      state: 'not_running',
      dnsName: null,
    })
    expect(await tailscaleStatus(fakeRunner({ stdout: 'not json' }).runner, BIN)).toEqual({ state: 'not_running', dnsName: null })
  })
})

describe('serveOn', () => {
  it('publishes the loopback port on the tailnet only', async () => {
    const { runner, calls } = fakeRunner({})
    expect(await serveOn(runner, BIN, 47821)).toBe('ok')
    expect(calls).toEqual([{ cmd: BIN, args: ['serve', '--bg', '--https=443', 'http://127.0.0.1:47821'], timeoutMs: 10_000 }])
    expect(calls.flatMap((c) => c.args).join(' ')).not.toMatch(/funnel/i)
  })

  it('maps HTTPS-not-enabled errors to https_off', async () => {
    const certs = 'error: HTTPS is not enabled for this tailnet; enable it in the admin console'
    expect(await serveOn(fakeRunner({ code: 1, stderr: certs }).runner, BIN, 47821)).toBe('https_off')
    const serveDisabled = 'Serve is not enabled on your tailnet.\nTo enable, visit:\n\n https://login.tailscale.com/f/serve?node=abc'
    expect(await serveOn(fakeRunner({ code: -1, stdout: serveDisabled }).runner, BIN, 47821)).toBe('https_off')
  })

  it('reports any other failure as serve_failed', async () => {
    expect(await serveOn(fakeRunner({ code: 1, stderr: 'permission denied' }).runner, BIN, 47821)).toBe('serve_failed')
    expect(await serveOn(fakeRunner({ code: -1 }).runner, BIN, 47821)).toBe('serve_failed')
  })
})

describe('serveOff', () => {
  it('turns off only the HTTPS listener the app added', async () => {
    const { runner, calls } = fakeRunner({})
    await serveOff(runner, BIN)
    expect(calls).toEqual([{ cmd: BIN, args: ['serve', '--https=443', 'off'], timeoutMs: 10_000 }])
  })
})
