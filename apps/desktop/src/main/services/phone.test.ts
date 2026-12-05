import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ApiError, type OnboardingInput } from '@allemni/contract'
import { createDevice, getFirstUser, openDb } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import type { Runner } from '../proc'
import { createContext } from './context'
import { createPhone, fileFlagStore, PHONE_PORT, type PhoneDeps } from './phone'
import { userApi } from './user'

const NOW = new Date('2026-11-12T09:00:00Z')
const BIN = '/opt/homebrew/bin/tailscale'
const DNS = 'mac.tail1234.ts.net'

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'ar',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: '2027-06-01',
  minutesPerDay: 20,
}

type Tailnet = { installed?: boolean; running?: boolean; serve?: { code: number; stderr: string } }

async function setup(o: Tailnet & { local?: boolean; stored?: boolean } = {}) {
  const ctx = await createContext({ db: await openDb({}), clock: () => NOW })
  await userApi(ctx).completeOnboarding(onboarding)
  const commands: string[][] = []
  const runner: Runner = async (cmd, args) => {
    if (cmd !== BIN) throw new Error(`unexpected program ${cmd}`)
    commands.push(args)
    if (args[0] === 'status') {
      const status = { BackendState: o.running === false ? 'Stopped' : 'Running', Self: { DNSName: `${DNS}.` } }
      return { stdout: JSON.stringify(status), stderr: '', code: 0 }
    }
    if (args[0] === 'serve' && args[1] === '--bg') return { stdout: '', ...(o.serve ?? { code: 0, stderr: '' }) }
    return { stdout: '', stderr: '', code: 0 }
  }
  const servers: { port: number; hosts: () => string[]; closed: boolean }[] = []
  let stored = o.stored ?? false
  const deps: PhoneDeps = {
    runner,
    exists: (p) => o.installed !== false && p === BIN,
    local: o.local ?? false,
    store: { load: () => stored, save: (v) => (stored = v) },
    pairing: { newCode: () => ({ code: '042917', expiresAt: new Date(NOW.getTime() + 5 * 60_000) }) },
    startServer: async ({ port, allowedHosts }) => {
      const server = { port, hosts: allowedHosts, closed: false }
      servers.push(server)
      return { port, close: async () => void (server.closed = true) }
    },
  }
  const phone = createPhone(ctx, deps)
  return { ctx, phone, api: phone.api, commands, servers, stored: () => stored }
}

const serveOffCalls = (commands: string[][]) => commands.filter((a) => a.join(' ') === 'serve --https=443 off')

describe('phone access', () => {
  it('starts off, with the tailnet state already visible', async () => {
    const { api, servers } = await setup()
    expect(await api.getPhoneStatus()).toEqual({ enabled: false, tailscale: 'ok', url: null, devices: [] })
    expect(servers).toEqual([])
  })

  it('without Tailscale stays off and starts no server', async () => {
    const { api, servers, stored } = await setup({ installed: false })
    expect(await api.setPhoneAccess({ enabled: true })).toMatchObject({ enabled: false, tailscale: 'not_installed', url: null })
    expect(servers).toEqual([])
    expect(stored()).toBe(false)
  })

  it('with Tailscale stopped stays off and starts no server', async () => {
    const { api, servers } = await setup({ running: false })
    expect(await api.setPhoneAccess({ enabled: true })).toMatchObject({ enabled: false, tailscale: 'not_running' })
    expect(servers).toEqual([])
  })

  it('enables on the fixed loopback port behind tailscale serve, then disables cleanly', async () => {
    const { api, servers, commands, stored } = await setup()
    expect(await api.setPhoneAccess({ enabled: true })).toEqual({ enabled: true, tailscale: 'ok', url: `https://${DNS}`, devices: [] })
    expect(servers).toHaveLength(1)
    expect(servers[0]?.port).toBe(PHONE_PORT)
    expect(servers[0]?.hosts()).toContain(DNS)
    expect(commands).toContainEqual(['serve', '--bg', '--https=443', `http://127.0.0.1:${PHONE_PORT}`])
    expect(stored()).toBe(true)

    expect(await api.setPhoneAccess({ enabled: false })).toMatchObject({ enabled: false, url: null })
    expect(servers[0]?.closed).toBe(true)
    expect(serveOffCalls(commands)).toHaveLength(1)
    expect(stored()).toBe(false)
  })

  it('enabling twice starts one server', async () => {
    const { api, servers } = await setup()
    await Promise.all([api.setPhoneAccess({ enabled: true }), api.setPhoneAccess({ enabled: true })])
    expect(servers).toHaveLength(1)
  })

  it('reports HTTPS off and closes the server it started', async () => {
    const { api, servers } = await setup({ serve: { code: 1, stderr: 'HTTPS is not enabled for this tailnet' } })
    expect(await api.setPhoneAccess({ enabled: true })).toMatchObject({ enabled: false, tailscale: 'https_off', url: null })
    expect(servers[0]?.closed).toBe(true)
    expect(await api.getPhoneStatus()).toMatchObject({ tailscale: 'https_off' })
  })

  it('in local dev mode serves loopback without touching Tailscale', async () => {
    const { api, commands } = await setup({ local: true, installed: false })
    expect(await api.setPhoneAccess({ enabled: true })).toMatchObject({ enabled: true, tailscale: 'ok', url: `http://127.0.0.1:${PHONE_PORT}` })
    expect(commands).toEqual([])
  })
})

describe('pairing codes', () => {
  it('needs phone access on', async () => {
    const { api } = await setup()
    await expect(api.createPairingCode()).rejects.toBeInstanceOf(ApiError)
  })

  it('returns the code, a pairing link on the tailnet name and its QR as SVG', async () => {
    const { api } = await setup()
    await api.setPhoneAccess({ enabled: true })
    const pairing = await api.createPairingCode()
    expect(pairing.code).toMatch(/^\d{6}$/)
    expect(pairing.url).toBe(`https://${DNS}/?pair=042917`)
    expect(pairing.expiresAt).toBe('2026-11-12T09:05:00.000Z')
    expect(pairing.qrSvg).toContain('<svg')
  })
})

describe('devices', () => {
  it('lists active devices and drops a revoked one', async () => {
    const { ctx, api } = await setup()
    const user = await getFirstUser(ctx.db)
    if (!user) throw new Error('no user')
    const phone = await createDevice(ctx.db, { userId: user.id, name: 'iPhone', tokenHash: 'a'.repeat(64) })
    const status = await api.getPhoneStatus()
    expect(status.devices).toEqual([{ id: phone.id, name: 'iPhone', createdAt: phone.createdAt.toISOString(), lastSeenAt: phone.lastSeenAt.toISOString() }])
    expect((await api.revokeDevice({ id: phone.id })).devices).toEqual([])
  })

  it('revoking an unknown device is not_found', async () => {
    const { api } = await setup()
    await expect(api.revokeDevice({ id: '6f1c2b0e-8a4d-4c3e-9b7a-1d2e3f4a5b6c' })).rejects.toMatchObject({ code: 'not_found' })
  })
})

describe('app lifecycle', () => {
  it('restore re-enables a stored choice; shutdown closes the server and serve but keeps the choice', async () => {
    const { phone, servers, commands, stored } = await setup({ stored: true })
    await phone.restore()
    expect(await phone.api.getPhoneStatus()).toMatchObject({ enabled: true })
    await phone.shutdown()
    expect(servers[0]?.closed).toBe(true)
    expect(serveOffCalls(commands)).toHaveLength(1)
    expect(stored()).toBe(true)
  })

  it('shutdown never runs serve off when the app did not turn serve on', async () => {
    const { phone, commands } = await setup()
    await phone.shutdown()
    expect(serveOffCalls(commands)).toEqual([])
  })
})

describe('fileFlagStore', () => {
  it('defaults to off and round-trips through the file', async () => {
    const file = join(await mkdtemp(join(tmpdir(), 'allemni-phone-')), 'phone.json')
    expect(fileFlagStore(file).load()).toBe(false)
    fileFlagStore(file).save(true)
    expect(fileFlagStore(file).load()).toBe(true)
  })
})
