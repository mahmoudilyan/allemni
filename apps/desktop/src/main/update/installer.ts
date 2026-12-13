import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, createWriteStream } from 'node:fs'
import { access, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { opensUpdateLink } from '../security'
import { MAX_ZIP_BYTES, type Manifest, verifyManifest } from './manifest'

/** The release's three self-update assets, all on github.com. */
export interface UpdateAssets {
  zipUrl: string
  manifestUrl: string
  signatureUrl: string
}

export const BUNDLE_ID = 'app.allemni.desktop'
const MANIFEST_TIMEOUT_MS = 15_000
/** The zip may be big on a slow line; this only stops a download that hangs. */
const ZIP_TIMEOUT_MS = 30 * 60 * 1000
/** GitHub answers a release download with a redirect to one of these. */
const DOWNLOAD_HOSTS = new Set(['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'])

/** The .app holding `execPath` (…/Allemni.app/Contents/MacOS/Allemni); null outside a bundle. */
export function bundleOf(execPath: string): string | null {
  return /^(\/.+\.app)\/Contents\/MacOS\/[^/]+$/.exec(execPath)?.[1] ?? null
}

/**
 * Where this app can replace itself: a bundle that is not on a mounted DMG, not a Gatekeeper translocated copy,
 * and that the user can rename in a folder they can write. Null means the notice falls back to the DMG.
 */
export async function replaceableBundle(execPath: string): Promise<string | null> {
  const bundle = bundleOf(execPath)
  if (!bundle || bundle.startsWith('/Volumes/') || bundle.includes('/AppTranslocation/')) return null
  try {
    await access(dirname(bundle), constants.W_OK)
    await access(bundle, constants.W_OK)
    return bundle
  } catch {
    return null
  }
}

function fromGitHub(url: string): boolean {
  if (!URL.canParse(url)) return false
  const u = new URL(url)
  return u.protocol === 'https:' && DOWNLOAD_HOSTS.has(u.hostname) && u.port === '' && u.username === '' && u.password === ''
}

/**
 * Runs `/bin/sh swap.sh <pid> <bundle> <staged>` after this app quits: waits for the pid to exit, copies the staged
 * app next to the old one, renames the old one aside and the new one into place, then opens it. A failed copy or
 * rename puts the old app back, so the learner always has one that opens.
 */
export const SWAP_SCRIPT = `#!/bin/sh
pid="$1"; target="$2"; staged="$3"
next="$target.update"; old="$target.previous"
i=0
while kill -0 "$pid" 2>/dev/null && [ "$i" -lt 300 ]; do sleep 0.2; i=$((i + 1)); done
rm -rf "$next" "$old"
if /usr/bin/ditto "$staged" "$next"; then
  /usr/bin/xattr -dr com.apple.quarantine "$next" 2>/dev/null
  if mv "$target" "$old"; then
    if mv "$next" "$target"; then rm -rf "$old"; else mv "$old" "$target"; fi
  fi
fi
rm -rf "$next"
/usr/bin/open "$target"
`

export interface InstallerDeps {
  fetch: typeof fetch
  /** The bundle to replace, from `replaceableBundle`. */
  bundle: string
  /** A folder only the updater uses (userData/updates); emptied before each download. */
  workDir: string
  /** Runs a macOS tool and resolves to its stdout; rejects on a non-zero exit. */
  run?: (file: string, args: string[]) => Promise<string>
  /** Starts the swap script, detached, so it outlives this app. */
  spawnSwap?: (script: string, args: string[]) => void
  publicKey?: string
}

export interface Installer {
  /** Downloads and checks the release; resolves to the staged .app. Reports 0–1 progress, or null before the size is known. */
  prepare(version: string, assets: UpdateAssets, onProgress: (progress: number | null) => void): Promise<string>
  /** Hands the staged app to the swap script. The caller quits the app right after. */
  swap(staged: string): Promise<void>
}

const execFileAsync = promisify(execFile)

async function runTool(file: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(file, args, { timeout: 5 * 60 * 1000, maxBuffer: 1024 * 1024 })
  return stdout
}

function spawnDetached(script: string, args: string[]): void {
  spawn('/bin/sh', [script, ...args], { detached: true, stdio: 'ignore' }).unref()
}

export function createInstaller(deps: InstallerDeps): Installer {
  const run = deps.run ?? runTool
  const spawnSwap = deps.spawnSwap ?? spawnDetached

  async function get(url: string, timeoutMs: number): Promise<Response> {
    if (!opensUpdateLink(url)) throw new Error('Not a release asset')
    const res = await deps.fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) })
    if (!fromGitHub(res.url || url)) throw new Error('Redirected off GitHub')
    if (!res.ok || !res.body) throw new Error(`Download failed: ${res.status}`)
    return res
  }

  async function text(url: string, maxBytes: number): Promise<Uint8Array> {
    const bytes = new Uint8Array(await (await get(url, MANIFEST_TIMEOUT_MS)).arrayBuffer())
    if (bytes.length > maxBytes) throw new Error('Too big')
    return bytes
  }

  async function manifestFor(version: string, assets: UpdateAssets): Promise<Manifest> {
    const [manifest, signature] = await Promise.all([text(assets.manifestUrl, 4096), text(assets.signatureUrl, 1024)])
    const checked = verifyManifest(manifest, Buffer.from(signature).toString('utf8'), version, deps.publicKey)
    if (!checked) throw new Error('The update’s signature does not match')
    return checked
  }

  async function download(url: string, manifest: Manifest, file: string, onProgress: (p: number | null) => void): Promise<void> {
    const res = await get(url, ZIP_TIMEOUT_MS)
    const hash = createHash('sha256')
    let received = 0
    let reported = -1
    const count = new Transform({
      transform(chunk: Buffer, _enc, done) {
        received += chunk.length
        if (received > manifest.size || received > MAX_ZIP_BYTES) return done(new Error('Bigger than the manifest says'))
        hash.update(chunk)
        const percent = Math.floor((received / manifest.size) * 100)
        if (percent !== reported) {
          reported = percent
          onProgress(percent / 100)
        }
        done(null, chunk)
      },
    })
    await pipeline(Readable.fromWeb(res.body as never), count, createWriteStream(file, { mode: 0o600 }))
    if (received !== manifest.size || hash.digest('hex') !== manifest.sha256) throw new Error('The download does not match the manifest')
  }

  async function checkApp(app: string, version: string): Promise<void> {
    const plist = join(app, 'Contents', 'Info.plist')
    const id = (await run('/usr/bin/plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', plist])).trim()
    const shortVersion = (await run('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', plist])).trim()
    if (id !== BUNDLE_ID || shortVersion !== version) throw new Error('The downloaded app is not this release')
    // Ad-hoc signed: this proves the bundle is whole and unmodified since signing; the manifest signature proves who made it.
    await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
  }

  return {
    async prepare(version, assets, onProgress) {
      onProgress(null)
      const manifest = await manifestFor(version, assets)
      await rm(deps.workDir, { recursive: true, force: true })
      await mkdir(deps.workDir, { recursive: true, mode: 0o700 })
      const zip = join(deps.workDir, manifest.file)
      await download(assets.zipUrl, manifest, zip, onProgress)
      const unpacked = join(deps.workDir, 'app')
      await run('/usr/bin/ditto', ['-x', '-k', zip, unpacked])
      await rm(zip, { force: true })
      const apps = (await readdir(unpacked)).filter((name) => name.endsWith('.app'))
      if (apps.length !== 1 || !apps[0]) throw new Error('The zip should hold one app')
      const staged = join(unpacked, apps[0])
      await checkApp(staged, manifest.version)
      return staged
    },
    async swap(staged) {
      const script = join(deps.workDir, 'swap.sh')
      await writeFile(script, SWAP_SCRIPT, { mode: 0o700 })
      spawnSwap(script, [String(process.pid), deps.bundle, staged])
    },
  }
}
