import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import { Readability } from '@mozilla/readability'
import { ApiError } from '@allemni/contract'
import { parseHTML } from 'linkedom'

const TIMEOUT_MS = 15_000
const MAX_BODY_BYTES = 5 * 1024 * 1024
const MAX_REDIRECTS = 3

export interface WebDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>
  /** Every address a host name resolves to. */
  resolve: (host: string) => Promise<string[]>
}

export const systemResolve = async (host: string): Promise<string[]> =>
  (await lookup(host, { all: true, verbatim: true })).map((a) => a.address)

/** The Mac itself and its networks: the phone server, Tailscale (CGNAT) and the router live here, plus addresses that are never a public web page. */
const BLOCKED = new BlockList()
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16], ['100.64.0.0', 10],
  ['192.0.0.0', 24], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) {
  BLOCKED.addSubnet(net, prefix, 'ipv4')
}
for (const [net, prefix] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8]] as const) BLOCKED.addSubnet(net, prefix, 'ipv6')

/** Full 8-group form of an IPv6 address (a trailing dotted IPv4 becomes two groups). */
function ipv6Groups(address: string): number[] {
  let a = address.toLowerCase().replace(/%.*$/u, '')
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/u.exec(a)
  if (v4) {
    const [b0, b1, b2, b3] = v4.slice(1).map(Number) as [number, number, number, number]
    a = `${a.slice(0, v4.index)}${((b0 << 8) | b1).toString(16)}:${((b2 << 8) | b3).toString(16)}`
  }
  const [head = '', tail] = a.split('::')
  const h = head ? head.split(':') : []
  const t = tail === undefined ? [] : tail ? tail.split(':') : []
  const groups = [...h, ...Array<string>(8 - h.length - t.length).fill('0'), ...t]
  return groups.map((g) => Number.parseInt(g, 16))
}

/**
 * The IPv4 address an IPv6 one carries, if any: mapped (`::ffff:a.b.c.d`), compatible (`::a.b.c.d`),
 * NAT64 (`64:ff9b::/96`) or 6to4 (`2002:AABB:CCDD::`). The URL parser rewrites `[::ffff:127.0.0.1]` as
 * `[::ffff:7f00:1]`, so the dotted form alone is not enough.
 */
function embeddedV4(address: string): string | null {
  const g = ipv6Groups(address)
  if (g.length !== 8 || g.some((n) => !Number.isInteger(n))) return null
  const [g0 = 0, g1 = 0, g2 = 0, , , g5 = 0, g6 = 0, g7 = 0] = g
  const v4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`
  const zeros = (from: number, to: number) => g.slice(from, to).every((n) => n === 0)
  if (zeros(0, 5) && (g5 === 0xffff || g5 === 0)) return v4(g6, g7)
  if (g0 === 0x64 && g1 === 0xff9b && zeros(2, 6)) return v4(g6, g7)
  if (g0 === 0x2002) return v4(g1, g2)
  return null
}

function blocked(address: string): boolean {
  const family = isIP(address)
  if (family === 0) return true
  if (family === 4) return BLOCKED.check(address, 'ipv4')
  const inner = embeddedV4(address)
  return (inner !== null && blocked(inner)) || BLOCKED.check(address, 'ipv6')
}

async function checkUrl(raw: string, resolve: WebDeps['resolve']): Promise<URL> {
  const url = URL.canParse(raw) ? new URL(raw) : null
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) throw new ApiError('invalid_input', 'bad_url')
  const host = url.hostname.replace(/^\[|\]$/gu, '')
  const addresses = isIP(host) ? [host] : await resolve(host).catch(() => [])
  if (addresses.length === 0) throw new ApiError('invalid_input', 'unreachable')
  if (addresses.some(blocked)) throw new ApiError('invalid_input', 'blocked_host')
  return url
}

/**
 * A learner-added page as its article text. Redirects are followed by hand so each hop is
 * checked again. The resolved addresses are checked, not pinned: a host that re-resolves to a
 * private address between the check and the fetch (DNS rebinding) is out of scope here.
 */
export async function fetchPage(raw: string, deps: WebDeps): Promise<{ title: string; text: string }> {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  let url = await checkUrl(raw, deps.resolve)
  for (let hop = 0; ; hop++) {
    const res = await deps.fetch(url.href, { redirect: 'manual', signal, headers: { accept: 'text/html' } })
    const location = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && location) {
      if (hop === MAX_REDIRECTS) throw new ApiError('invalid_input', 'too_many_redirects')
      url = await checkUrl(new URL(location, url).href, deps.resolve)
      continue
    }
    if (!res.ok) throw new ApiError('invalid_input', `http_${res.status}`)
    return article(await readCapped(res), url)
  }
}

async function readCapped(res: Response): Promise<string> {
  if (Number(res.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) throw new ApiError('invalid_input', 'too_large')
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of res.body ?? []) {
    size += chunk.byteLength
    if (size > MAX_BODY_BYTES) throw new ApiError('invalid_input', 'too_large')
    chunks.push(chunk)
  }
  return new TextDecoder().decode(Buffer.concat(chunks))
}

function article(html: string, url: URL): { title: string; text: string } {
  const { document } = parseHTML(html)
  const parsed = new Readability(document).parse()
  const text = parsed?.textContent?.replace(/[ \t]+/gu, ' ').replace(/\s*\n\s*/gu, '\n').trim()
  if (!text) throw new ApiError('invalid_input', 'no_article')
  return { title: parsed?.title?.trim() || url.hostname, text }
}
