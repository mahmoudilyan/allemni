import type { Runner } from '../proc'

export type TailscaleStatus = { state: 'ok' | 'not_running'; dnsName: string | null }
export type ServeResult = 'ok' | 'https_off' | 'serve_failed'

const CANDIDATES = ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/opt/homebrew/bin/tailscale', '/usr/local/bin/tailscale']
const TIMEOUT_MS = 10_000

/** Tailscale prints these when the tailnet has HTTPS certificates or Serve turned off; both are fixed in the admin console. */
const HTTPS_OFF = /https|certificate|serve is not enabled/i

export function findTailscale(exists: (path: string) => boolean): string | null {
  return CANDIDATES.find(exists) ?? null
}

export async function tailscaleStatus(runner: Runner, bin: string): Promise<TailscaleStatus> {
  const r = await runner(bin, ['status', '--json'], { timeoutMs: TIMEOUT_MS })
  if (r.code !== 0) return { state: 'not_running', dnsName: null }
  try {
    const status = JSON.parse(r.stdout) as { BackendState?: unknown; Self?: { DNSName?: unknown } }
    if (status.BackendState !== 'Running') return { state: 'not_running', dnsName: null }
    const name = status.Self?.DNSName
    return { state: 'ok', dnsName: typeof name === 'string' && name !== '' ? name.replace(/\.$/, '') : null }
  } catch {
    return { state: 'not_running', dnsName: null }
  }
}

/** Tailnet-only HTTPS in front of the loopback server. The app never runs `tailscale funnel`. */
export async function serveOn(runner: Runner, bin: string, port: number): Promise<ServeResult> {
  const r = await runner(bin, ['serve', '--bg', '--https=443', `http://127.0.0.1:${port}`], { timeoutMs: TIMEOUT_MS })
  if (r.code === 0) return 'ok'
  return HTTPS_OFF.test(`${r.stderr}\n${r.stdout}`) ? 'https_off' : 'serve_failed'
}

export async function serveOff(runner: Runner, bin: string): Promise<void> {
  await runner(bin, ['serve', '--https=443', 'off'], { timeoutMs: TIMEOUT_MS })
}
