import { mkdtemp, readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createSecretStore, type SafeStorageLike } from './secrets'

const safeStorage: SafeStorageLike = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(`enc:${Buffer.from(s).toString('base64')}`),
  decryptString: (b) => Buffer.from(b.toString().replace(/^enc:/, ''), 'base64').toString(),
}

async function store() {
  const userDataDir = await mkdtemp(join(tmpdir(), 'allemni-secrets-'))
  return { userDataDir, secrets: createSecretStore({ safeStorage, userDataDir }) }
}

describe('createSecretStore', () => {
  it('keeps each named secret in its own encrypted file', async () => {
    const { userDataDir, secrets } = await store()
    secrets.save('anthropic', 'sk-ant-1')
    secrets.save('elevenlabs', 'sk_eleven_2')

    expect(secrets.read('anthropic')).toBe('sk-ant-1')
    expect(secrets.read('elevenlabs')).toBe('sk_eleven_2')
    expect((await readdir(join(userDataDir, 'secrets'))).sort()).toEqual(['anthropic.key', 'elevenlabs.key'])
    expect((await readFile(join(userDataDir, 'secrets', 'elevenlabs.key'))).toString()).not.toContain('sk_eleven_2')
  })

  it('clearing one leaves the other', async () => {
    const { secrets } = await store()
    secrets.save('anthropic', 'sk-ant-1')
    secrets.save('elevenlabs', 'sk_eleven_2')
    secrets.clear('elevenlabs')
    expect(secrets.read('elevenlabs')).toBeNull()
    expect(secrets.read('anthropic')).toBe('sk-ant-1')
  })

  it('the Anthropic shortcuts read and write the anthropic secret', async () => {
    const { secrets } = await store()
    secrets.saveApiKey('sk-ant-1')
    expect(secrets.read('anthropic')).toBe('sk-ant-1')
    secrets.clearApiKey()
    expect(secrets.readApiKey()).toBeNull()
  })

  it('tells a missing secret from one that can no longer be decrypted', async () => {
    const { userDataDir, secrets } = await store()
    expect(secrets.state('anthropic')).toBe('missing')
    secrets.saveApiKey('sk-ant-1')
    expect(secrets.state('anthropic')).toBe('stored')
    // After a rename or re-sign, the keychain no longer opens the old file.
    const renamed = createSecretStore({
      safeStorage: { ...safeStorage, decryptString: () => { throw new Error('Error while decrypting the ciphertext provided to safeStorage.decryptString.') } },
      userDataDir,
    })
    expect(renamed.readApiKey()).toBeNull()
    expect(renamed.state('anthropic')).toBe('unreadable')
    renamed.clearApiKey()
    expect(renamed.state('anthropic')).toBe('missing')
  })

  it('refuses to save without OS encryption', async () => {
    const userDataDir = await mkdtemp(join(tmpdir(), 'allemni-secrets-'))
    const secrets = createSecretStore({ safeStorage: { ...safeStorage, isEncryptionAvailable: () => false }, userDataDir })
    expect(() => secrets.save('elevenlabs', 'sk_eleven_2')).toThrow(/encryption/)
    expect(secrets.read('elevenlabs')).toBeNull()
  })
})
