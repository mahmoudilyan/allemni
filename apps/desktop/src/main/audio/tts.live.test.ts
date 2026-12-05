import { mkdtemp, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { execRunner } from '../proc'
import { createTts } from './tts'

describe.runIf(process.env['ALLEMNI_LIVE_AUDIO'] === '1')('tts (live say + afconvert)', () => {
  it('speaks Merhaba with Yelda into a non-empty m4a', async () => {
    const root = await mkdtemp(join(tmpdir(), 'allemni-tts-live-'))
    const dir = join(root, 'audio')
    const tts = createTts({ runner: execRunner, dir, tmpDir: join(root, 'tmp') })

    const result = await tts.synthesize('Merhaba, nasılsın?', 'tr')

    expect(result).toHaveProperty('key')
    const { key } = result as { key: string }
    expect((await stat(join(dir, `${key}.m4a`))).size).toBeGreaterThan(0)
  })
})
