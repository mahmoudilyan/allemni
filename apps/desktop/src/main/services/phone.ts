import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { ApiError, type DeviceDTO, type PhoneStatusDTO, type TailscaleState, type AllemniApi } from '@allemni/contract'
import { getFirstUser, listDevices, revokeDevice } from '@allemni/db'
import QRCode from 'qrcode'
import { findTailscale, serveOff, serveOn, tailscaleStatus } from '../phone/tailscale'
import type { Runner } from '../proc'
import type { ServiceContext } from './context'

export const PHONE_PORT = 47821

export type PhoneServer = { port: number; close(): Promise<void> }

/** Whether the learner turned phone access on, kept across restarts. */
export interface FlagStore {
  load(): boolean
  save(enabled: boolean): void
}

export interface PhoneDeps {
  runner: Runner
  exists: (path: string) => boolean
  /** Dev and e2e only: serve plain loopback and skip Tailscale. */
  local: boolean
  store: FlagStore
  pairing: { newCode(): { code: string; expiresAt: Date | string } }
  startServer: (a: { port: number; allowedHosts: () => string[] }) => Promise<PhoneServer>
}

export type PhoneApi = Pick<AllemniApi, 'getPhoneStatus' | 'setPhoneAccess' | 'createPairingCode' | 'revokeDevice'>

/** `bin` is set only when this app turned `tailscale serve` on, so only then does it turn it off. */
type Live = { server: PhoneServer; origin: string; bin: string | null }

export function fileFlagStore(file: string): FlagStore {
  return {
    load() {
      try {
        return (JSON.parse(readFileSync(file, 'utf8')) as { enabled?: unknown }).enabled === true
      } catch {
        return false
      }
    },
    save(enabled) {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, JSON.stringify({ enabled }))
    },
  }
}

export function createPhone(ctx: ServiceContext, deps: PhoneDeps) {
  let live: Live | null = null
  let failure: 'https_off' | 'serve_failed' | null = null
  let queue: Promise<unknown> = Promise.resolve()

  /** Turning access on and off starts processes and a server; one change at a time. */
  function serial<T>(run: () => Promise<T>): Promise<T> {
    const next = queue.then(run)
    queue = next.catch(() => {})
    return next
  }

  const loopback = (port: number) => [`127.0.0.1:${port}`, `localhost:${port}`]

  async function enable(): Promise<void> {
    if (live) return
    if (deps.local) {
      const server = await deps.startServer({ port: PHONE_PORT, allowedHosts: () => loopback(PHONE_PORT) })
      live = { server, origin: `http://127.0.0.1:${server.port}`, bin: null }
      return
    }
    const bin = findTailscale(deps.exists)
    if (!bin) return
    const status = await tailscaleStatus(deps.runner, bin)
    if (status.state !== 'ok') return
    const dnsName = status.dnsName
    // Without a MagicDNS name there is no certificate, which the learner fixes in the same admin page as HTTPS.
    if (!dnsName) {
      failure = 'https_off'
      return
    }
    const server = await deps.startServer({ port: PHONE_PORT, allowedHosts: () => [...loopback(PHONE_PORT), dnsName] })
    const served = await serveOn(deps.runner, bin, server.port)
    if (served !== 'ok') {
      failure = served
      await server.close()
      return
    }
    failure = null
    live = { server, origin: `https://${dnsName}`, bin }
  }

  async function disable(): Promise<void> {
    if (!live) return
    const { server, bin } = live
    live = null
    if (bin) await serveOff(deps.runner, bin)
    await server.close()
  }

  async function tailnetState(): Promise<TailscaleState> {
    if (deps.local) return 'ok'
    const bin = findTailscale(deps.exists)
    if (!bin) return 'not_installed'
    if ((await tailscaleStatus(deps.runner, bin)).state === 'not_running') return 'not_running'
    return failure ?? 'ok'
  }

  async function devices(): Promise<DeviceDTO[]> {
    const user = await getFirstUser(ctx.db)
    if (!user) return []
    return (await listDevices(ctx.db, user.id))
      .filter((d) => d.revokedAt === null)
      .map((d) => ({ id: d.id, name: d.name, createdAt: d.createdAt.toISOString(), lastSeenAt: d.lastSeenAt.toISOString() }))
  }

  async function status(): Promise<PhoneStatusDTO> {
    return { enabled: live !== null, tailscale: await tailnetState(), url: live?.origin ?? null, devices: await devices() }
  }

  const api: PhoneApi = {
    getPhoneStatus: status,
    async setPhoneAccess({ enabled }) {
      await serial(async () => {
        await (enabled ? enable() : disable())
        deps.store.save(live !== null)
      })
      return status()
    },
    async createPairingCode() {
      const origin = live?.origin
      if (!origin) throw new ApiError('invalid_input', 'Turn on phone access first')
      const { code, expiresAt } = deps.pairing.newCode()
      const url = `${origin}/?pair=${code}`
      return { code, expiresAt: new Date(expiresAt).toISOString(), url, qrSvg: await QRCode.toString(url, { type: 'svg', margin: 1 }) }
    },
    async revokeDevice({ id }) {
      if (!(await devices()).some((d) => d.id === id)) throw new ApiError('not_found', 'No such device')
      await revokeDevice(ctx.db, id, ctx.clock())
      return status()
    },
  }

  return {
    api,
    /** At startup: turn access back on if the learner left it on. */
    restore: () => serial(async () => (deps.store.load() ? enable() : undefined)),
    /** At quit: close the server and undo our `tailscale serve`, keeping the learner's choice. */
    shutdown: () => serial(disable),
  }
}
