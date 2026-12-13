import { createPublicKey, verify } from 'node:crypto'
import { z } from 'zod'
import { formatVersion, parseVersion } from './version'

/**
 * The key that signs every self-update. Its private half never leaves the release machine
 * (`~/.config/allemni/update-signing-key.pem`, used by `scripts/sign-update.mjs`), so a release
 * someone else uploaded to GitHub cannot pass `verifyManifest`.
 */
export const UPDATE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAwefLg0TQi6yYM+WOAVtlaoxMUzs0TMSRseFWZ3jRwV0=
-----END PUBLIC KEY-----
`

/** The release assets a self-update reads: the zipped app, what it should be, and the signature of that. */
export const ZIP_ASSET = 'Allemni-arm64.zip'
export const MANIFEST_ASSET = 'allemni-update.json'
export const SIGNATURE_ASSET = 'allemni-update.json.sig'
/** No Allemni zip comes near this; a bigger download is cut off. */
export const MAX_ZIP_BYTES = 1024 * 1024 * 1024

export interface Manifest {
  version: string
  file: typeof ZIP_ASSET
  size: number
  /** Lowercase hex SHA-256 of the zip. */
  sha256: string
}

const ManifestJson = z.strictObject({
  version: z.string().max(64),
  file: z.literal(ZIP_ASSET),
  size: z.number().int().positive().max(MAX_ZIP_BYTES),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
})

/**
 * The manifest, when `signature` (base64 Ed25519 over the exact manifest bytes) checks out against `publicKey`
 * and it names `version`; null otherwise. Naming the version stops an old signed manifest from being replayed
 * for a newer tag.
 */
export function verifyManifest(manifest: Uint8Array, signature: string, version: string, publicKey = UPDATE_PUBLIC_KEY): Manifest | null {
  try {
    const sig = Buffer.from(signature.trim(), 'base64')
    if (sig.length !== 64) return null
    if (!verify(null, manifest, createPublicKey(publicKey), sig)) return null
    const parsed = ManifestJson.safeParse(JSON.parse(Buffer.from(manifest).toString('utf8')))
    if (!parsed.success) return null
    const v = parseVersion(parsed.data.version)
    if (!v || formatVersion(v) !== version) return null
    return { ...parsed.data, version }
  } catch {
    return null
  }
}
