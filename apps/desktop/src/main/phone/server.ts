import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import { PHONE_METHODS, STT_MAX_BYTES, type AppEvent, type Method, type AllemniApi } from '@allemni/contract'
import { z } from 'zod'
import { type AudioSources, phoneAudioRoute, serveAudioPath } from '../audio/protocol'
import { dispatch } from './dispatch'
import type { Pairing } from './pairing'

const API_MAX_BYTES = 64 * 1024
const STT_PER_MINUTE = 20
const HEARTBEAT_MS = 25_000
const COOKIE = 'tm_device'

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; media-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src https://www.youtube-nocookie.com; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

const PHONE = new Set<string>(PHONE_METHODS)
const STATIC_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const PairBody = z.object({ code: z.string().regex(/^\d{6}$/), name: z.string().trim().min(1).max(60) })

export interface EventHub {
  emit(e: AppEvent): void
  /** Returns the unsubscribe function. */
  subscribe(listener: (e: AppEvent) => void): () => void
}

/** `ctx.emit` fans out through this: the desktop window and every open phone stream subscribe. */
export function createEventHub(): EventHub {
  const listeners = new Set<(e: AppEvent) => void>()
  return {
    emit: (e) => {
      for (const listener of listeners) listener(e)
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

export interface PhoneServer {
  port: number
  close(): Promise<void>
}

/** Static files the phone app loads before pairing: the page, hashed assets, icons, the manifest and the worker. */
function staticFile(path: string): { file: string; immutable: boolean } | null {
  if (path === '/' || path === '/index.html') return { file: 'index.html', immutable: false }
  if (path === '/manifest.webmanifest' || path === '/sw.js') return { file: path.slice(1), immutable: false }
  const [, dir, name] = /^\/(assets|icons)\/([^/]+)$/.exec(path) ?? []
  if (!dir || !name || !STATIC_NAME.test(name)) return null
  return { file: `${dir}/${name}`, immutable: dir === 'assets' }
}

function cookieToken(req: IncomingMessage): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=')
    if (key === COOKIE) return value.join('=')
  }
  return undefined
}

function send(res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}): void {
  if (body === undefined) {
    res.writeHead(status, headers).end()
    return
  }
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers }).end(JSON.stringify(body))
}

/** Reads the body, or returns null once it passes `limit` (the rest is discarded). */
async function readBody(req: IncomingMessage, limit: number): Promise<Buffer | null> {
  if (Number(req.headers['content-length'] ?? 0) > limit) {
    req.resume()
    return null
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.byteLength
    if (size > limit) {
      req.resume()
      return null
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

/**
 * The phone's HTTP surface, bound to 127.0.0.1 only; `tailscale serve` publishes it to the tailnet.
 * `api` must already build phone audio urls (`/audio/<key>.m4a`) and emit change events.
 */
export async function startPhoneServer(a: {
  api: AllemniApi
  pairing: Pairing
  port: number
  /** Extra `Host` values, i.e. the tailnet DNS name from `tailscale status --json`. */
  allowedHosts: () => string[]
  staticDir: string
  /** The same audio the Mac plays, under `/audio/`. */
  audio: AudioSources
  events: EventHub
  /** Off only for the dev server on plain http://127.0.0.1, which would drop a Secure cookie. */
  secureCookie: boolean
}): Promise<PhoneServer> {
  const cookieFlags = a.secureCookie ? 'HttpOnly; Secure; SameSite=Strict; Path=/' : 'HttpOnly; SameSite=Strict; Path=/'
  const streams = new Set<ServerResponse>()
  const sttCalls = new Map<string, number[]>()
  let port = a.port

  const hostAllowed = (host: string | undefined) =>
    host !== undefined &&
    [`127.0.0.1:${port}`, `localhost:${port}`, ...a.allowedHosts()].some((h) => h.toLowerCase() === host.toLowerCase())

  function sttAllowed(deviceId: string): boolean {
    const now = Date.now()
    const recent = (sttCalls.get(deviceId) ?? []).filter((t) => now - t < 60_000)
    if (recent.length >= STT_PER_MINUTE) return false
    sttCalls.set(deviceId, [...recent, now])
    return true
  }

  async function pair(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readBody(req, API_MAX_BYTES)
    if (!body) return send(res, 413)
    let parsed: z.infer<typeof PairBody>
    try {
      parsed = PairBody.parse(JSON.parse(body.toString('utf8')))
    } catch {
      return send(res, 400, { ok: false, error: 'invalid' })
    }
    const result = await a.pairing.redeem(parsed.code, parsed.name)
    if ('error' in result) return send(res, result.error === 'locked' ? 429 : 400, { ok: false, error: result.error })
    send(res, 200, { ok: true, data: null }, { 'Set-Cookie': `${COOKIE}=${result.token}; ${cookieFlags}; Max-Age=31536000` })
  }

  function openStream(req: IncomingMessage, res: ServerResponse, token: string | undefined): void {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' })
    res.write(': connected\n\n')
    const unsubscribe = a.events.subscribe((e) => res.write(`data: ${JSON.stringify(e)}\n\n`))
    // Re-checks the device so a revoked phone stops hearing events within one beat.
    const heartbeat = setInterval(() => {
      void a.pairing.authenticate(token).then((device) => (device ? res.write(': ping\n\n') : res.end()))
    }, HEARTBEAT_MS)
    streams.add(res)
    res.on('close', () => {
      unsubscribe()
      clearInterval(heartbeat)
      streams.delete(res)
    })
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value)
    if (!hostAllowed(req.headers.host)) return send(res, 421)
    const url = new URL(req.url ?? '/', 'http://phone.invalid')
    const path = url.pathname

    if (req.method === 'GET') {
      const asset = staticFile(path)
      if (asset) {
        const file = await readFile(join(a.staticDir, asset.file)).catch(() => null)
        if (!file) return send(res, 404)
        const type = CONTENT_TYPES[extname(asset.file)] ?? 'application/octet-stream'
        const cache = asset.immutable ? { 'Cache-Control': 'public, max-age=31536000, immutable' } : {}
        res.writeHead(200, { 'Content-Type': type, ...cache }).end(file)
        return
      }
    }
    // A custom header forces a CORS preflight, which this server never answers: no cross-site POST gets through.
    if (req.method === 'POST' && req.headers['x-allemni'] !== '1') return send(res, 403)
    if (req.method === 'POST' && path === '/pair') return pair(req, res)

    const token = cookieToken(req)
    const device = await a.pairing.authenticate(token)
    if (!device) return send(res, 401)

    const method = /^\/api\/([A-Za-z]+)$/.exec(path)?.[1]
    if (req.method === 'POST' && method !== undefined) {
      if (!PHONE.has(method)) return send(res, 404)
      const body = await readBody(req, API_MAX_BYTES)
      if (!body) return send(res, 413)
      let input: unknown
      try {
        input = body.byteLength === 0 ? undefined : JSON.parse(body.toString('utf8'))
      } catch {
        return send(res, 400, { ok: false, error: { code: 'invalid_input', message: 'invalid JSON' } })
      }
      return send(res, 200, await dispatch(a.api, method as Method, input))
    }
    if (req.method === 'POST' && path === '/stt') {
      if (!sttAllowed(device.id)) {
        req.resume()
        return send(res, 429)
      }
      const body = await readBody(req, STT_MAX_BYTES)
      if (!body) return send(res, 413)
      const lang = url.searchParams.get('lang') ?? undefined
      return send(res, 200, await dispatch(a.api, 'transcribe', { audio: new Uint8Array(body), lang }))
    }
    if (req.method === 'GET' && path.startsWith('/audio/')) {
      const clip = await serveAudioPath(a.audio, phoneAudioRoute(path.slice('/audio/'.length)), req.headers.range ?? null)
      res.writeHead(clip.status, Object.fromEntries(clip.headers)).end(Buffer.from(await clip.arrayBuffer()))
      return
    }
    if (req.method === 'GET' && path === '/events') return openStream(req, res, token)
    if (req.method === 'POST' && path === '/unpair') {
      req.resume()
      await a.pairing.revoke(device.id)
      return send(res, 200, { ok: true, data: null }, { 'Set-Cookie': `${COOKIE}=; ${cookieFlags}; Max-Age=0` })
    }
    send(res, 404)
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      console.error('[phone] request failed', error)
      if (res.headersSent) res.destroy()
      else send(res, 500)
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(a.port, '127.0.0.1', () => resolve())
  })
  port = (server.address() as AddressInfo).port

  let closing: Promise<void> | undefined
  return {
    port,
    close: () =>
      (closing ??= new Promise<void>((resolve) => {
        for (const stream of streams) stream.end()
        server.close(() => resolve())
        server.closeAllConnections()
      })),
  }
}
