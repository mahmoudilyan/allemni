import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { Fetch } from './free/download'
import { findYtDlp, YTDLP_BIN } from './youtube'

export interface YtDlpPin {
  url: string
  bytes: number
  sha256: string
}

/** Checked against the release's SHA2-256SUMS and its download on 2026-11-14. */
export const YTDLP_PIN: YtDlpPin = {
  url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.10.26/yt-dlp_macos',
  bytes: 37_466_304,
  sha256: '0f922c15ccc0b83eefa1c8bc9104e434318c4bf16e408e1ee93b7745a6efe0aa',
}

/** Development and e2e only: a stand-in release file, pinned at the real url so its download takes the same checks. */
export async function releasePin(file: string): Promise<YtDlpPin> {
  const bytes = await readFile(file)
  return { url: YTDLP_PIN.url, bytes: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex') }
}

/** GitHub serves release assets by redirecting to one of its asset hosts; the final url must be one of these. */
const HOSTS = new Set(['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'])

export type YtDlpResult = { path: string } | { error: 'checksum' | 'network' | 'cancelled' }

class Refused extends Error {}

function assertAllowed(url: string): void {
  const parsed = URL.canParse(url) ? new URL(url) : null
  if (parsed?.protocol !== 'https:' || !HOSTS.has(parsed.hostname)) throw new Refused(`refused ${url}`)
}

/** Without a shell; a file that never had the attribute makes xattr exit 1, which is fine. */
function unquarantine(file: string): Promise<void> {
  return new Promise((resolve) => execFile('/usr/bin/xattr', ['-d', 'com.apple.quarantine', file], { shell: false }, () => resolve()))
}

/**
 * yt-dlp from Homebrew, else the copy in `dir`, else the pinned build downloaded into `dir`.
 * The download streams to `yt-dlp.part` and becomes `yt-dlp` only once its size and hash match, so a
 * failure or a cancel leaves nothing.
 */
export async function ensureYtDlp(a: {
  dir: string
  fetch: Fetch
  signal: AbortSignal
  onProgress?: (done: number, total: number) => void
  pin?: YtDlpPin
  exists?: (path: string) => boolean
}): Promise<YtDlpResult> {
  const found = findYtDlp(a.exists ?? existsSync, null, a.dir)
  if (found) return { path: found }
  const pin = a.pin ?? YTDLP_PIN
  const target = join(a.dir, YTDLP_BIN)
  const part = `${target}.part`
  await mkdir(a.dir, { recursive: true })
  try {
    assertAllowed(pin.url)
    const res = await a.fetch(pin.url, { signal: a.signal })
    if (res.url) assertAllowed(res.url)
    if (!res.ok || !res.body) return { error: 'network' }
    const hash = createHash('sha256')
    let done = 0
    const out = await open(part, 'w', 0o600)
    try {
      const reader = res.body.getReader()
      for (let r = await reader.read(); !r.done; r = await reader.read()) {
        if (a.signal.aborted) {
          await reader.cancel()
          break
        }
        done += r.value.byteLength
        if (done > pin.bytes) {
          await reader.cancel()
          break
        }
        hash.update(r.value)
        await out.write(r.value)
        a.onProgress?.(done, pin.bytes)
      }
    } finally {
      await out.close()
    }
    if (a.signal.aborted) return await failed(part, 'cancelled')
    if (done !== pin.bytes || hash.digest('hex') !== pin.sha256) return await failed(part, 'checksum')
    await chmod(part, 0o755)
    await unquarantine(part)
    await rename(part, target)
    return { path: target }
  } catch {
    return failed(part, a.signal.aborted ? 'cancelled' : 'network')
  }
}

async function failed(part: string, error: 'checksum' | 'network' | 'cancelled'): Promise<YtDlpResult> {
  await rm(part, { force: true })
  return { error }
}
