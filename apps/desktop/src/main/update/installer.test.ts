import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bundleOf, createInstaller, replaceableBundle, SWAP_SCRIPT, type UpdateAssets } from './installer'
import { UPDATE_PUBLIC_KEY, verifyManifest, ZIP_ASSET } from './manifest'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const PUBLIC = publicKey.export({ type: 'spki', format: 'pem' }).toString()
const BASE = 'https://github.com/mahmoudilyan/allemni/releases/download/v1.2.0/'
const ASSETS: UpdateAssets = { zipUrl: `${BASE}${ZIP_ASSET}`, manifestUrl: `${BASE}allemni-update.json`, signatureUrl: `${BASE}allemni-update.json.sig` }
const ZIP = new Uint8Array(4096).map((_, i) => i % 251)

function signed(over: Record<string, unknown> = {}, key = privateKey) {
  const manifest = Buffer.from(
    JSON.stringify({ version: '1.2.0', file: ZIP_ASSET, size: ZIP.length, sha256: createHash('sha256').update(ZIP).digest('hex'), ...over }),
  )
  return { manifest, signature: sign(null, manifest, key).toString('base64') }
}

describe('verifyManifest', () => {
  it('accepts a manifest signed by the update key that names this version', () => {
    const { manifest, signature } = signed()
    expect(verifyManifest(manifest, signature, '1.2.0', PUBLIC)).toMatchObject({ version: '1.2.0', size: ZIP.length })
  })

  it('refuses another key, changed bytes, another version and another file', () => {
    const other = generateKeyPairSync('ed25519').privateKey
    const { manifest, signature } = signed()
    expect(verifyManifest(manifest, signed({}, other).signature, '1.2.0', PUBLIC)).toBeNull()
    expect(verifyManifest(Buffer.from(manifest.toString().replace('4096', '4097')), signature, '1.2.0', PUBLIC)).toBeNull()
    expect(verifyManifest(manifest, signature, '1.3.0', PUBLIC)).toBeNull()
    const evil = signed({ file: '../evil.zip' })
    expect(verifyManifest(evil.manifest, evil.signature, '1.2.0', PUBLIC)).toBeNull()
    expect(verifyManifest(manifest, 'not base64 at all', '1.2.0', PUBLIC)).toBeNull()
  })

  it('the app trusts the release key by default, not a test key', () => {
    const { manifest, signature } = signed()
    expect(verifyManifest(manifest, signature, '1.2.0')).toBeNull()
    expect(UPDATE_PUBLIC_KEY).toContain('BEGIN PUBLIC KEY')
  })
})

describe('where the app can replace itself', () => {
  let dir = ''
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }))

  it('finds the bundle from the executable', () => {
    expect(bundleOf('/Applications/Allemni.app/Contents/MacOS/Allemni')).toBe('/Applications/Allemni.app')
    expect(bundleOf('/usr/local/bin/electron')).toBeNull()
  })

  it('a writable bundle, but never the DMG or a translocated copy', async () => {
    dir = mkdtempSync(join(tmpdir(), 'allemni-bundle-'))
    mkdirSync(join(dir, 'Allemni.app', 'Contents', 'MacOS'), { recursive: true })
    expect(await replaceableBundle(join(dir, 'Allemni.app/Contents/MacOS/Allemni'))).toBe(join(dir, 'Allemni.app'))
    expect(await replaceableBundle('/Volumes/Allemni/Allemni.app/Contents/MacOS/Allemni')).toBeNull()
    expect(await replaceableBundle('/private/var/folders/x/AppTranslocation/ABC/d/Allemni.app/Contents/MacOS/Allemni')).toBeNull()
    expect(await replaceableBundle(join(dir, 'Missing.app/Contents/MacOS/Allemni'))).toBeNull()
  })
})

describe('createInstaller', () => {
  let dir = ''
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }))

  function setup(o: { manifest?: ReturnType<typeof signed>; zip?: Uint8Array; zipHost?: string; plist?: Record<string, string>; codesign?: boolean } = {}) {
    dir = mkdtempSync(join(tmpdir(), 'allemni-update-'))
    const { manifest, signature } = o.manifest ?? signed()
    const body = (url: string): [string | Uint8Array, string] => {
      if (url === ASSETS.manifestUrl) return [manifest, url]
      if (url === ASSETS.signatureUrl) return [signature, url]
      return [o.zip ?? ZIP, `https://${o.zipHost ?? 'release-assets.githubusercontent.com'}/x`]
    }
    const fetch = vi.fn(async (url: string) => {
      const [b, finalUrl] = body(url)
      const res = new Response(b)
      Object.defineProperty(res, 'url', { value: finalUrl })
      return res
    })
    const plist = { CFBundleIdentifier: 'app.allemni.desktop', CFBundleShortVersionString: '1.2.0', ...o.plist }
    const run = vi.fn(async (file: string, args: string[]) => {
      if (file === '/usr/bin/ditto') mkdirSync(join(args[3] ?? '', 'Allemni.app', 'Contents'), { recursive: true })
      if (file === '/usr/bin/plutil') return `${plist[args[1] as keyof typeof plist]}\n`
      if (file === '/usr/bin/codesign' && o.codesign === false) throw new Error('invalid signature')
      return ''
    })
    const spawnSwap = vi.fn()
    const installer = createInstaller({ fetch: fetch as unknown as typeof globalThis.fetch, bundle: '/Applications/Allemni.app', workDir: join(dir, 'updates'), run, spawnSwap, publicKey: PUBLIC })
    return { installer, fetch, run, spawnSwap }
  }

  it('downloads, checks and stages the release, reporting progress', async () => {
    const { installer, run } = setup()
    const progress: (number | null)[] = []
    const staged = await installer.prepare('1.2.0', ASSETS, (p) => progress.push(p))
    expect(staged).toBe(join(dir, 'updates', 'app', 'Allemni.app'))
    expect(progress[0]).toBeNull()
    expect(progress.at(-1)).toBe(1)
    expect(run).toHaveBeenCalledWith('/usr/bin/codesign', ['--verify', '--deep', '--strict', staged])
    expect(existsSync(join(dir, 'updates', ZIP_ASSET))).toBe(false)
  })

  it('stops before downloading the zip when the signature does not check out', async () => {
    const { installer, fetch } = setup({ manifest: signed({}, generateKeyPairSync('ed25519').privateKey) })
    await expect(installer.prepare('1.2.0', ASSETS, () => {})).rejects.toThrow(/signature/)
    expect(fetch).not.toHaveBeenCalledWith(ASSETS.zipUrl, expect.anything())
  })

  it('refuses a zip that differs from the manifest, or one served from another host', async () => {
    await expect(setup({ zip: ZIP.map((b) => b ^ 1) }).installer.prepare('1.2.0', ASSETS, () => {})).rejects.toThrow(/does not match/)
    await expect(setup({ zip: new Uint8Array(ZIP.length + 1) }).installer.prepare('1.2.0', ASSETS, () => {})).rejects.toThrow(/Bigger/)
    await expect(setup({ zipHost: 'evil.example' }).installer.prepare('1.2.0', ASSETS, () => {})).rejects.toThrow(/off GitHub/)
  })

  it('refuses an app that is not this release, or whose seal is broken', async () => {
    await expect(setup({ plist: { CFBundleShortVersionString: '1.1.0' } }).installer.prepare('1.2.0', ASSETS, () => {})).rejects.toThrow(/not this release/)
    await expect(setup({ plist: { CFBundleIdentifier: 'com.evil' } }).installer.prepare('1.2.0', ASSETS, () => {})).rejects.toThrow(/not this release/)
    await expect(setup({ codesign: false }).installer.prepare('1.2.0', ASSETS, () => {})).rejects.toThrow(/invalid signature/)
  })

  it('swap hands the staged app and this pid to the swap script', async () => {
    const { installer, spawnSwap } = setup()
    const staged = await installer.prepare('1.2.0', ASSETS, () => {})
    await installer.swap(staged)
    const script = join(dir, 'updates', 'swap.sh')
    expect(readFileSync(script, 'utf8')).toBe(SWAP_SCRIPT)
    expect(spawnSwap).toHaveBeenCalledWith(script, [String(process.pid), '/Applications/Allemni.app', staged])
  })
})
