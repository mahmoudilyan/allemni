import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** The slice of Electron's `safeStorage` this module uses, so tests can swap it. */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean
  encryptString(plain: string): Buffer
  decryptString(encrypted: Buffer): string
}

export type SecretName = 'anthropic' | 'elevenlabs' | 'google' | 'simli'

/** `unreadable`: the file is there but the OS keychain no longer opens it (the app was renamed or re-signed). */
export type SecretState = 'missing' | 'stored' | 'unreadable'

/** Holds API keys in main only, one encrypted file each under `secrets/`; nothing here crosses IPC. */
export interface SecretStore {
  save(name: SecretName, value: string): void
  /** null when the secret is not stored or can no longer be decrypted. */
  read(name: SecretName): string | null
  state(name: SecretName): SecretState
  clear(name: SecretName): void
  saveApiKey(key: string): void
  readApiKey(): string | null
  clearApiKey(): void
}

export function createSecretStore(a: { safeStorage: SafeStorageLike; userDataDir: string }): SecretStore {
  const dir = join(a.userDataDir, 'secrets')
  const file = (name: SecretName) => join(dir, `${name}.key`)

  function save(name: SecretName, value: string) {
    if (!a.safeStorage.isEncryptionAvailable()) throw new Error('OS encryption is unavailable; the API key was not saved')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    writeFileSync(file(name), a.safeStorage.encryptString(value), { mode: 0o600 })
  }

  function read(name: SecretName) {
    try {
      return a.safeStorage.decryptString(readFileSync(file(name)))
    } catch {
      return null
    }
  }

  function state(name: SecretName): SecretState {
    if (!existsSync(file(name))) return 'missing'
    return read(name) === null ? 'unreadable' : 'stored'
  }

  function clear(name: SecretName) {
    rmSync(file(name), { force: true })
  }

  return {
    save,
    read,
    state,
    clear,
    saveApiKey: (key) => save('anthropic', key),
    readApiKey: () => read('anthropic'),
    clearApiKey: () => clear('anthropic'),
  }
}
