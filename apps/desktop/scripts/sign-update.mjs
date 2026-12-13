#!/usr/bin/env node
// Signs the self-update for the release in dist/: writes allemni-update.json (version, size and SHA-256 of
// Allemni-arm64.zip) and allemni-update.json.sig (base64 Ed25519 over those exact bytes).
//
// The private key stays on the release machine, never in the repo or on GitHub:
//   ALLEMNI_UPDATE_KEY=/path/to/key.pem, default ~/.config/allemni/update-signing-key.pem
// Its public half is UPDATE_PUBLIC_KEY in src/main/update/manifest.ts; the script refuses a key that does not match.
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { createReadStream, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Buffer } from 'node:buffer'
import console from 'node:console'
import process from 'node:process'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const ZIP = 'Allemni-arm64.zip'
const keyFile = process.env.ALLEMNI_UPDATE_KEY ?? join(homedir(), '.config', 'allemni', 'update-signing-key.pem')

const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const privateKey = createPrivateKey(readFileSync(keyFile))
const publicPem = createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }).toString().trim()
const embedded = /`(-----BEGIN PUBLIC KEY-----[\s\S]+?-----END PUBLIC KEY-----)/.exec(readFileSync(join(root, 'src/main/update/manifest.ts'), 'utf8'))?.[1]
if (embedded?.trim() !== publicPem) {
  console.error(`The key in ${keyFile} is not the one the app trusts (UPDATE_PUBLIC_KEY in src/main/update/manifest.ts).`)
  process.exit(1)
}

const zip = join(dist, ZIP)
const hash = createHash('sha256')
for await (const chunk of createReadStream(zip)) hash.update(chunk)
const manifest = Buffer.from(JSON.stringify({ version, file: ZIP, size: statSync(zip).size, sha256: hash.digest('hex') }))
writeFileSync(join(dist, 'allemni-update.json'), manifest)
writeFileSync(join(dist, 'allemni-update.json.sig'), sign(null, manifest, privateKey).toString('base64') + '\n')
console.log(`Signed the ${version} update: dist/allemni-update.json and dist/allemni-update.json.sig`)
