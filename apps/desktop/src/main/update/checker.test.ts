import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { UpdateStatusDTO } from '@allemni/contract'
import type { Installer } from './installer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createUpdateChecker,
  type DismissStore,
  fakeRelease,
  fileDismissStore,
  LATEST_RELEASE_URL,
  parseRelease,
  updateMode,
} from './checker'

const DMG = 'https://github.com/mahmoudilyan/allemni/releases/download/v1.2.0/Allemni-arm64.dmg'
const NOTES = 'https://github.com/mahmoudilyan/allemni/releases/tag/v1.2.0'

const release = (over: Record<string, unknown> = {}) => ({
  tag_name: 'v1.2.0',
  html_url: NOTES,
  draft: false,
  prerelease: false,
  assets: [
    { name: 'Allemni-arm64.dmg.blockmap', browser_download_url: `${DMG}.blockmap` },
    { name: 'Allemni-arm64.dmg', browser_download_url: DMG },
  ],
  ...over,
})

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...init.headers }, ...init })

function memoryStore(initial: string | null = null): DismissStore {
  let dismissed = initial
  return { load: () => dismissed, save: (v) => void (dismissed = v) }
}

function setup(fetchImpl: (url: string, init?: RequestInit) => Promise<Response>, o: { current?: string; store?: DismissStore; now?: () => number } = {}) {
  const fetch = vi.fn(fetchImpl)
  const openExternal = vi.fn<(url: string) => Promise<void>>(async () => {})
  const changes: UpdateStatusDTO[] = []
  const checker = createUpdateChecker({
    current: o.current ?? '1.0.0',
    fetch: fetch as unknown as typeof globalThis.fetch,
    store: o.store ?? memoryStore(),
    openExternal,
    onChange: (s) => changes.push(s),
    clock: o.now,
  })
  return { checker, fetch, openExternal, changes }
}

describe('parseRelease', () => {
  it('takes the version, the release page and the DMG', () => {
    expect(parseRelease(release())).toEqual({ version: '1.2.0', notesUrl: NOTES, downloadUrl: DMG, assets: null })
  })

  it('without the DMG, Download opens the release page', () => {
    expect(parseRelease(release({ assets: [] }))?.downloadUrl).toBe(NOTES)
  })

  it('refuses drafts, pre-releases, unreadable tags and links off github.com', () => {
    expect(parseRelease(release({ draft: true }))).toBeNull()
    expect(parseRelease(release({ prerelease: true }))).toBeNull()
    expect(parseRelease(release({ tag_name: 'latest' }))).toBeNull()
    expect(parseRelease(release({ html_url: 'https://evil.example/mahmoudilyan/allemni/releases/tag/v1.2.0' }))).toBeNull()
    expect(parseRelease(release({ assets: [{ name: 'Allemni-arm64.dmg', browser_download_url: 'https://objects.githubusercontent.com/x.dmg' }] }))).toBeNull()
    expect(parseRelease(release({ assets: [{ name: 'Allemni-arm64.dmg', browser_download_url: 'http://github.com/mahmoudilyan/allemni/releases/x.dmg' }] }))).toBeNull()
    expect(parseRelease({ message: 'Not Found' })).toBeNull()
    expect(parseRelease(null)).toBeNull()
  })
})

describe('updateMode', () => {
  it('a packaged app asks GitHub and ignores the fake', () => {
    expect(updateMode(true, { ALLEMNI_FAKE_UPDATE: '9.9.9' })).toEqual({ kind: 'github' })
  })

  it('dev and e2e never ask GitHub; ALLEMNI_FAKE_UPDATE fakes a release', () => {
    expect(updateMode(false, {})).toEqual({ kind: 'off' })
    expect(updateMode(false, { ALLEMNI_FAKE_UPDATE: 'nonsense' })).toEqual({ kind: 'off' })
    expect(updateMode(false, { ALLEMNI_FAKE_UPDATE: '9.9.9' })).toEqual({ kind: 'fake', release: fakeRelease('9.9.9') })
    expect(fakeRelease('v9.9.9')?.downloadUrl).toBe('https://github.com/mahmoudilyan/allemni/releases/download/v9.9.9/Allemni-arm64.dmg')
  })
})

describe('createUpdateChecker', () => {
  it('a newer release on GitHub is available, and the window hears about it once', async () => {
    const { checker, fetch, changes } = setup(async () => json(release()))
    expect(checker.status()).toEqual({ available: false, version: null, install: { state: 'manual' } })
    await checker.check()
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0] ?? []
    expect(url).toBe(LATEST_RELEASE_URL)
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    expect(new Headers(init?.headers).has('authorization')).toBe(false)
    expect(checker.status()).toEqual({ available: true, version: '1.2.0', install: { state: 'manual' } })
    await checker.check()
    expect(changes).toEqual([{ available: true, version: '1.2.0', install: { state: 'manual' } }])
  })

  it('the same or an older version is not an update', async () => {
    for (const current of ['1.2.0', '1.10.0']) {
      const { checker } = setup(async () => json(release()), { current })
      await checker.check()
      expect(checker.status().available).toBe(false)
    }
  })

  it('fails silently: offline, a timeout, a 404, a 500 or odd JSON leave no update', async () => {
    const failures = [
      async () => Promise.reject(new TypeError('fetch failed')),
      async () => Promise.reject(new DOMException('timed out', 'TimeoutError')),
      async () => new Response('Not Found', { status: 404 }),
      async () => new Response('oops', { status: 500 }),
      async () => new Response('not json', { status: 200 }),
      async () => json({ tag_name: 42 }),
    ]
    for (const fail of failures) {
      const { checker, changes } = setup(fail)
      await expect(checker.check()).resolves.toBeUndefined()
      expect(checker.status()).toEqual({ available: false, version: null, install: { state: 'manual' } })
      expect(changes).toEqual([])
    }
  })

  it('respects the rate limit: no request until GitHub’s reset time', async () => {
    let now = 1_000_000
    let limited = true
    const { checker, fetch } = setup(
      async () => (limited ? new Response('rate limited', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '2000' } }) : json(release())),
      { now: () => now },
    )
    await checker.check()
    expect(fetch).toHaveBeenCalledTimes(1)
    now = 1_500_000
    await checker.check()
    expect(fetch).toHaveBeenCalledTimes(1)
    limited = false
    now = 2_000_000
    await checker.check()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(checker.status().available).toBe(true)
  })

  it('a 429 with Retry-After waits that long', async () => {
    let now = 0
    const { checker, fetch } = setup(async () => new Response('', { status: 429, headers: { 'retry-after': '60' } }), { now: () => now })
    await checker.check()
    now = 59_000
    await checker.check()
    expect(fetch).toHaveBeenCalledTimes(1)
    now = 60_000
    await checker.check()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('sends the last ETag, and a 304 keeps what it knew', async () => {
    let calls = 0
    const { checker, fetch } = setup(async () => (calls++ === 0 ? json(release(), { headers: { etag: '"abc"' } }) : new Response(null, { status: 304 })))
    await checker.check()
    await checker.check()
    expect(new Headers(fetch.mock.calls[1]?.[1]?.headers).get('if-none-match')).toBe('"abc"')
    expect(checker.status()).toEqual({ available: true, version: '1.2.0', install: { state: 'manual' } })
  })

  it('dismissing hides this version only, across launches, until a later one is out', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'allemni-update-'))
    try {
      const store = fileDismissStore(join(dir, 'update.json'))
      let tag = 'v1.2.0'
      const first = setup(async () => json(release({ tag_name: tag })), { store })
      await first.checker.check()
      expect(first.checker.dismiss('1.2.0')).toEqual({ available: false, version: null, install: { state: 'manual' } })
      expect(first.changes.at(-1)).toEqual({ available: false, version: null, install: { state: 'manual' } })

      const relaunched = setup(async () => json(release({ tag_name: tag })), { store: fileDismissStore(join(dir, 'update.json')) })
      await relaunched.checker.check()
      expect(relaunched.checker.status().available).toBe(false)

      tag = 'v1.3.0'
      await relaunched.checker.check()
      expect(relaunched.checker.status()).toEqual({ available: true, version: '1.3.0', install: { state: 'manual' } })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('opens only the release’s own github.com links, and nothing without an update', async () => {
    const { checker, openExternal } = setup(async () => json(release()))
    await expect(checker.open('download')).rejects.toMatchObject({ code: 'not_found' })
    await checker.check()
    await checker.open('download')
    await checker.open('notes')
    expect(openExternal.mock.calls.map(([url]) => url)).toEqual([DMG, NOTES])
  })

  it('a fake release needs no request', async () => {
    const fetch = vi.fn()
    const checker = createUpdateChecker({
      current: '1.0.0',
      fetch: fetch as unknown as typeof globalThis.fetch,
      store: memoryStore(),
      openExternal: async () => {},
      fake: fakeRelease('9.9.9'),
    })
    checker.start()
    await checker.check()
    checker.stop()
    expect(fetch).not.toHaveBeenCalled()
    expect(checker.status()).toEqual({ available: true, version: '9.9.9', install: { state: 'manual' } })
  })

  it('start checks now and again every interval, until stopped', async () => {
    vi.useFakeTimers()
    try {
      const fetch = vi.fn(async () => json(release()))
      const checker = createUpdateChecker({
        current: '1.0.0',
        fetch: fetch as unknown as typeof globalThis.fetch,
        store: memoryStore(),
        openExternal: async () => {},
        intervalMs: 1000,
      })
      checker.start()
      await vi.advanceTimersByTimeAsync(0)
      expect(fetch).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1000)
      expect(fetch).toHaveBeenCalledTimes(2)
      checker.stop()
      await vi.advanceTimersByTimeAsync(5000)
      expect(fetch).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })
})

afterEach(() => vi.restoreAllMocks())

describe('self-update', () => {
  const BASE = 'https://github.com/mahmoudilyan/allemni/releases/download/v1.2.0/'
  const withUpdate = () =>
    release({
      assets: [
        { name: 'Allemni-arm64.dmg', browser_download_url: DMG },
        { name: 'Allemni-arm64.zip', browser_download_url: `${BASE}Allemni-arm64.zip` },
        { name: 'allemni-update.json', browser_download_url: `${BASE}allemni-update.json` },
        { name: 'allemni-update.json.sig', browser_download_url: `${BASE}allemni-update.json.sig` },
      ],
    })

  function setupInstall(prepare: Installer['prepare'], body = withUpdate()) {
    const installer = { prepare: vi.fn(prepare), swap: vi.fn(async () => {}) }
    const quit = vi.fn()
    const changes: UpdateStatusDTO[] = []
    const checker = createUpdateChecker({
      current: '1.0.0',
      fetch: (async () => json(body)) as unknown as typeof fetch,
      store: memoryStore(),
      openExternal: async () => {},
      onChange: (s) => changes.push(s),
      installer,
      quit,
    })
    return { checker, installer, quit, changes }
  }

  it('reads the signed update from the release', () => {
    expect(parseRelease(withUpdate())?.assets).toEqual({
      zipUrl: `${BASE}Allemni-arm64.zip`,
      manifestUrl: `${BASE}allemni-update.json`,
      signatureUrl: `${BASE}allemni-update.json.sig`,
    })
  })

  it('without the signed update, or an app that can replace itself, the notice falls back to the DMG', async () => {
    const { checker } = setupInstall(async () => '', release())
    await checker.check()
    expect(checker.status().install).toEqual({ state: 'manual' })
    expect(() => checker.install()).toThrow(/by hand/)

    const plain = createUpdateChecker({ current: '1.0.0', fetch: (async () => json(withUpdate())) as unknown as typeof fetch, store: memoryStore(), openExternal: async () => {} })
    await plain.check()
    expect(plain.status().install).toEqual({ state: 'manual' })
  })

  it('downloads in the background, then restarts into it', async () => {
    let finish: (staged: string) => void = () => {}
    const { checker, installer, quit, changes } = setupInstall((_v, _a, onProgress) => {
      onProgress(0.5)
      return new Promise((resolve) => (finish = resolve))
    })
    await checker.check()
    expect(checker.status().install).toEqual({ state: 'idle' })
    await expect(checker.restart()).rejects.toThrow(/No update downloaded/)

    expect(checker.install().install).toEqual({ state: 'downloading', progress: 0.5 })
    // A second click while it downloads does not start another.
    checker.install()
    expect(installer.prepare).toHaveBeenCalledTimes(1)

    finish('/staged/Allemni.app')
    await vi.waitFor(() => expect(checker.status().install).toEqual({ state: 'ready' }))
    expect(changes.at(-1)?.install).toEqual({ state: 'ready' })

    await checker.restart()
    expect(installer.swap).toHaveBeenCalledWith('/staged/Allemni.app')
    expect(quit).toHaveBeenCalled()
  })

  it('a failed download says so and can be tried again', async () => {
    const { checker, installer } = setupInstall(async () => {
      throw new Error('offline')
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await checker.check()
    checker.install()
    await vi.waitFor(() => expect(checker.status().install).toEqual({ state: 'failed' }))
    checker.install()
    expect(installer.prepare).toHaveBeenCalledTimes(2)
  })
})
