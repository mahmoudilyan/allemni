import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const execFile = vi.hoisted(() => vi.fn((_file: string, _args: string[], _opts: object, done: () => void) => done()))
vi.mock('node:child_process', () => ({ execFile }))
import type { Fetch } from './free/download'
import { ensureYtDlp, releasePin, YTDLP_PIN, type YtDlpPin } from './ytdlp-bin'

const BODY = '#!/bin/sh\necho yt-dlp\n'
const pin: YtDlpPin = {
  ...YTDLP_PIN,
  bytes: BODY.length,
  sha256: createHash('sha256').update(BODY).digest('hex'),
}

const dir = () => join(mkdtempSync(join(tmpdir(), 'allemni-ytdlp-')), 'bin')
const nothingInstalled = () => false

/** Answers like GitHub: the release url redirects to the asset host, whose response carries the final url. */
function github(body: string, o: { finalUrl?: string; onRead?: () => void } = {}) {
  return vi.fn<Fetch>(async () => {
    const bytes = new TextEncoder().encode(body)
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        o.onRead?.()
        c.enqueue(bytes)
        c.close()
      },
    })
    const res = new Response(stream, { status: 200 })
    Object.defineProperty(res, 'url', { value: o.finalUrl ?? 'https://release-assets.githubusercontent.com/github-production-release-asset/1/2' })
    return res
  })
}

describe('ensureYtDlp', () => {
  it('pins the 2026.10.26 macOS release', () => {
    expect(YTDLP_PIN).toEqual({
      url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.10.26/yt-dlp_macos',
      bytes: 37_466_304,
      sha256: '0f922c15ccc0b83eefa1c8bc9104e434318c4bf16e408e1ee93b7745a6efe0aa',
    })
  })

  it('downloads the pinned build into dir as an executable yt-dlp, reporting progress', async () => {
    const bin = dir()
    const fetch = github(BODY)
    const progress: number[] = []
    const result = await ensureYtDlp({ dir: bin, fetch, pin, exists: nothingInstalled, onProgress: (done) => progress.push(done), signal: new AbortController().signal })
    expect(result).toEqual({ path: join(bin, 'yt-dlp') })
    expect(fetch).toHaveBeenCalledWith(pin.url, expect.anything())
    expect(readFileSync(join(bin, 'yt-dlp'), 'utf8')).toBe(BODY)
    expect(statSync(join(bin, 'yt-dlp')).mode & 0o777).toBe(0o755)
    expect(progress.at(-1)).toBe(BODY.length)
    expect(readdirSync(bin)).toEqual(['yt-dlp'])
    // The quarantine flag is removed by running xattr directly, never through a shell.
    expect(execFile).toHaveBeenCalledWith('/usr/bin/xattr', ['-d', 'com.apple.quarantine', join(bin, 'yt-dlp.part')], { shell: false }, expect.any(Function))
  })

  it('a checksum mismatch leaves no file', async () => {
    const bin = dir()
    const result = await ensureYtDlp({ dir: bin, fetch: github('#!/bin/sh\nevil\n!!'), pin, exists: nothingInstalled, signal: new AbortController().signal })
    expect(result).toEqual({ error: 'checksum' })
    expect(readdirSync(bin)).toEqual([])
  })

  it('an abort leaves no .part', async () => {
    const bin = dir()
    const controller = new AbortController()
    const result = await ensureYtDlp({ dir: bin, fetch: github(BODY, { onRead: () => controller.abort() }), pin, exists: nothingInstalled, signal: controller.signal })
    expect(result).toEqual({ error: 'cancelled' })
    expect(readdirSync(bin)).toEqual([])
  })

  it('a redirect to a host off the allowlist is refused', async () => {
    const bin = dir()
    const result = await ensureYtDlp({ dir: bin, fetch: github(BODY, { finalUrl: 'https://evil.example.com/yt-dlp' }), pin, exists: nothingInstalled, signal: new AbortController().signal })
    expect(result).toEqual({ error: 'network' })
    expect(readdirSync(bin)).toEqual([])
  })

  it('a network failure is reported as such', async () => {
    const bin = dir()
    const fetch = vi.fn<Fetch>(async () => Promise.reject(new TypeError('fetch failed')))
    expect(await ensureYtDlp({ dir: bin, fetch, pin, exists: nothingInstalled, signal: new AbortController().signal })).toEqual({ error: 'network' })
  })

  it('a Homebrew yt-dlp is used without downloading', async () => {
    const fetch = github(BODY)
    const result = await ensureYtDlp({ dir: dir(), fetch, pin, exists: (p) => p === '/opt/homebrew/bin/yt-dlp', signal: new AbortController().signal })
    expect(result).toEqual({ path: '/opt/homebrew/bin/yt-dlp' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('a copy downloaded before is used without downloading', async () => {
    const bin = dir()
    const fetch = github(BODY)
    const result = await ensureYtDlp({ dir: bin, fetch, pin, exists: (p) => p === join(bin, 'yt-dlp'), signal: new AbortController().signal })
    expect(result).toEqual({ path: join(bin, 'yt-dlp') })
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('releasePin', () => {
  it('pins a stand-in release file at the real release url, so e2e downloads go through the same checks', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'allemni-ytdlp-')), 'yt-dlp-release.sh')
    writeFileSync(file, BODY)
    expect(await releasePin(file)).toEqual(pin)
  })
})
