import { existsSync } from 'node:fs'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { execRunner } from '../proc'
import { createStt } from './stt'

/** Needs `brew install whisper-cpp` and the model in ALLEMNI_STT_MODEL_DIR (e.g. the app's `<userData>/models`). */
describe.runIf(process.env['ALLEMNI_LIVE_STT'] === '1')('stt (live whisper-cli)', () => {
  it('hears Merhaba spoken by Yelda', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'allemni-stt-live-'))
    const txt = join(dir, 'say.txt')
    const wav = join(dir, 'say.wav')
    await writeFile(txt, 'Merhaba')
    const said = await execRunner('/usr/bin/say', ['-v', 'Yelda', '-f', txt, '-o', wav, '--file-format=WAVE', '--data-format=LEI16@16000'], { timeoutMs: 20_000 })
    expect(said.code).toBe(0)

    const stt = createStt({
      runner: execRunner,
      exists: existsSync,
      modelDir: process.env['ALLEMNI_STT_MODEL_DIR'] ?? join(dir, 'models'),
      tmpDir: dir,
      fetch: () => Promise.reject(new Error('the live test does not download the model')),
    })
    expect(stt.status()).toBe('ready')

    const result = await stt.transcribe(await readFile(wav), 'tr')
    expect(result).toHaveProperty('text')
    expect((result as { text: string }).text.toLowerCase()).toContain('merhaba')
  })
})
