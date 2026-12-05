import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { ApiError, type UpdateStatusDTO } from '@allemni/contract'
import { z } from 'zod'
import { opensUpdateLink } from '../security'
import { formatVersion, isNewer, parseVersion } from './version'

/** Where Allemni is released, and the one asset the notice downloads. */
export const UPDATE_REPO = 'mahmoudilyan/allemni'
export const LATEST_RELEASE_URL = `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`
export const DMG_ASSET = 'Allemni-arm64.dmg'
export const CHECK_EVERY_MS = 24 * 60 * 60 * 1000
const TIMEOUT_MS = 10_000
/** When GitHub says we are rate limited but not until when. */
const RATE_LIMIT_BACKOFF_MS = 60 * 60 * 1000

export interface Release {
  /** "1.2.0", without the tag's "v". */
  version: string
  /** The release page on github.com. */
  notesUrl: string
  /** The DMG on github.com; the release page when the release has none. */
  downloadUrl: string
}

const ReleaseJson = z.object({
  tag_name: z.string().max(64),
  html_url: z.string().max(500),
  draft: z.boolean().optional(),
  prerelease: z.boolean().optional(),
  assets: z.array(z.object({ name: z.string(), browser_download_url: z.string().max(500) })).default([]),
})

/** A published, non-pre-release GitHub release whose links stay on github.com; null otherwise. */
export function parseRelease(json: unknown): Release | null {
  const parsed = ReleaseJson.safeParse(json)
  if (!parsed.success || parsed.data.draft || parsed.data.prerelease) return null
  const version = parseVersion(parsed.data.tag_name)
  if (!version) return null
  const notesUrl = parsed.data.html_url
  const downloadUrl = parsed.data.assets.find((a) => a.name === DMG_ASSET)?.browser_download_url ?? notesUrl
  if (!opensUpdateLink(notesUrl) || !opensUpdateLink(downloadUrl)) return null
  return { version: formatVersion(version), notesUrl, downloadUrl }
}

/** Development and e2e only: `ALLEMNI_FAKE_UPDATE=<version>` stands in for a release on GitHub, with no request. */
export function fakeRelease(version: string): Release | null {
  const v = parseVersion(version)
  if (!v) return null
  const tag = `v${formatVersion(v)}`
  return {
    version: formatVersion(v),
    notesUrl: `https://github.com/${UPDATE_REPO}/releases/tag/${tag}`,
    downloadUrl: `https://github.com/${UPDATE_REPO}/releases/download/${tag}/${DMG_ASSET}`,
  }
}

/**
 * A packaged app asks GitHub and ignores the fake. A dev or e2e build never asks: it has no newer release,
 * unless `ALLEMNI_FAKE_UPDATE=<version>` fakes one.
 */
export function updateMode(isPackaged: boolean, env: NodeJS.ProcessEnv): { kind: 'github' } | { kind: 'fake'; release: Release } | { kind: 'off' } {
  if (isPackaged) return { kind: 'github' }
  const release = env['ALLEMNI_FAKE_UPDATE'] ? fakeRelease(env['ALLEMNI_FAKE_UPDATE']) : null
  return release ? { kind: 'fake', release } : { kind: 'off' }
}

/** The version the learner dismissed the notice for, kept across launches. */
export interface DismissStore {
  load(): string | null
  save(version: string): void
}

export function fileDismissStore(file: string): DismissStore {
  return {
    load() {
      try {
        const { dismissed } = JSON.parse(readFileSync(file, 'utf8')) as { dismissed?: unknown }
        return typeof dismissed === 'string' ? dismissed : null
      } catch {
        return null
      }
    },
    save(version) {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, JSON.stringify({ dismissed: version }))
    },
  }
}

export interface UpdateDeps {
  /** `app.getVersion()`. */
  current: string
  fetch: typeof fetch
  store: DismissStore
  /** `shell.openExternal`; only ever called with a URL `opensUpdateLink` allows. */
  openExternal: (url: string) => Promise<void>
  /** Called when the status changes, to push it to the window. */
  onChange?: (status: UpdateStatusDTO) => void
  clock?: () => number
  /** Stands in for GitHub (development and e2e); no request is made. */
  fake?: Release | null
  intervalMs?: number
  timeoutMs?: number
}

export interface UpdateChecker {
  /** Checks now, then every `intervalMs`. */
  start(): void
  stop(): void
  /** One check; never throws. */
  check(): Promise<void>
  status(): UpdateStatusDTO
  open(link: 'download' | 'notes'): Promise<void>
  dismiss(version: string): UpdateStatusDTO
}

const NONE: UpdateStatusDTO = { available: false, version: null }

/**
 * Asks GitHub for the latest release and tells the window when it is newer than this app.
 *
 * Without an Apple Developer ID the app cannot replace itself, so the notice only opens the DMG in the
 * browser. Once the app is Developer-ID signed and notarized, `electron-updater` (autoUpdater with the
 * GitHub provider) can take over in `open('download')`: download, verify and install on quit. The
 * check, the status, the dismissal and the notice stay as they are.
 */
export function createUpdateChecker(deps: UpdateDeps): UpdateChecker {
  const clock = deps.clock ?? Date.now
  const timeoutMs = deps.timeoutMs ?? TIMEOUT_MS
  let latest: Release | null = deps.fake ?? null
  let etag: string | null = null
  let notBefore = 0
  let timer: ReturnType<typeof setInterval> | undefined
  let running: Promise<void> | null = null

  function status(): UpdateStatusDTO {
    if (!latest || !isNewer(latest.version, deps.current) || deps.store.load() === latest.version) return NONE
    return { available: true, version: latest.version }
  }

  async function fetchLatest(): Promise<void> {
    if (clock() < notBefore) return
    const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
    // A 304 for an unchanged release does not count against GitHub's rate limit.
    if (etag) headers['If-None-Match'] = etag
    const res = await deps.fetch(LATEST_RELEASE_URL, { headers, signal: AbortSignal.timeout(timeoutMs) })
    if (res.status === 304) return
    if (res.status === 403 || res.status === 429) {
      const reset = Number(res.headers.get('x-ratelimit-reset'))
      const retryAfter = Number(res.headers.get('retry-after'))
      notBefore =
        retryAfter > 0 ? clock() + retryAfter * 1000 : reset > 0 ? Math.max(reset * 1000, clock()) : clock() + RATE_LIMIT_BACKOFF_MS
      return
    }
    // 404: nothing released yet.
    if (!res.ok) return
    const release = parseRelease(await res.json())
    etag = res.headers.get('etag')
    latest = release
  }

  async function check(): Promise<void> {
    if (deps.fake !== undefined) return
    running ??= (async () => {
      const before = status()
      try {
        await fetchLatest()
      } catch {
        // Offline, timed out or an odd answer: say nothing and try again next time.
      }
      const after = status()
      if (after.available !== before.available || after.version !== before.version) deps.onChange?.(after)
    })().finally(() => (running = null))
    return running
  }

  return {
    start() {
      if (timer) return
      void check()
      timer = setInterval(() => void check(), deps.intervalMs ?? CHECK_EVERY_MS)
      timer.unref?.()
    },
    stop() {
      clearInterval(timer)
      timer = undefined
    },
    check,
    status,
    async open(link) {
      if (!status().available || !latest) throw new ApiError('not_found', 'No newer release')
      const url = link === 'download' ? latest.downloadUrl : latest.notesUrl
      // parseRelease already checked it; the allowlist is checked again where the URL leaves the app.
      if (!opensUpdateLink(url)) throw new ApiError('not_found', 'No newer release')
      await deps.openExternal(url)
    },
    dismiss(version) {
      deps.store.save(version)
      const next = status()
      deps.onChange?.(next)
      return next
    },
  }
}
