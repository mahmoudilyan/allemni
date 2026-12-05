import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createElevenLabs } from './elevenlabs'
import { fakeAudio, fakeElevenLabsFetch, fakeGoogleTtsFetch } from './fake'
import { createGoogleTts } from './google'
import { createStt } from './stt'
import { createTts } from './tts'

const CLIP = join(import.meta.dirname, '../../../e2e/fixtures/merhaba.m4a')

/** One second of 16 kHz mono PCM16 silence. */
function silence(): Uint8Array {
  const data = 32_000
  const bytes = new Uint8Array(44 + data)
  const v = new DataView(bytes.buffer)
  const ascii = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  ascii(0, 'RIFF')
  v.setUint32(4, 36 + data, true)
  ascii(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, 16_000, true)
  v.setUint32(28, 32_000, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  ascii(36, 'data')
  v.setUint32(40, data, true)
  return bytes
}

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'allemni-fake-audio-'))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('fakeAudio', () => {
  it('speaks each Turkish text as its own playable copy of the fixture clip, with the Yelda voice', async () => {
    const tts = createTts({ runner: fakeAudio(CLIP).runner, dir: join(root, 'audio'), tmpDir: join(root, 'tmp') })
    expect(await tts.voices()).toEqual([{ name: 'Yelda', lang: 'tr_TR' }])
    const clip = await readFile(CLIP)
    const files = []
    for (const text of ['Merhaba', 'Günaydın', 'İyi akşamlar']) {
      const result = await tts.synthesize(text, 'tr')
      if (!('key' in result)) throw new Error(`synthesize failed: ${result.error}`)
      const file = await readFile(join(root, 'audio', `${result.key}.m4a`))
      // The clip plus one trailing MP4 'free' box, which players skip.
      expect(file.subarray(0, clip.byteLength)).toEqual(clip)
      expect(file.subarray(clip.byteLength + 4, clip.byteLength + 8).toString('latin1')).toBe('free')
      expect(file.readUInt32BE(clip.byteLength)).toBe(file.byteLength - clip.byteLength)
      files.push(file.toString('hex'))
    }
    expect(new Set(files).size).toBe(3)
  })

  it('hears "Merhaba" in any recording, with whisper and the model in place', async () => {
    const { runner, exists } = fakeAudio(CLIP)
    const stt = createStt({ runner, exists, modelDir: join(root, 'models'), tmpDir: join(root, 'tmp'), fetch })
    expect(stt.status()).toBe('ready')
    expect(await stt.transcribe(silence(), 'tr')).toEqual({ text: 'Merhaba' })
  })
})

describe('fakeElevenLabsFetch', () => {
  const eleven = (key: string) => createElevenLabs({ key: () => key, fetch: fakeElevenLabsFetch() })

  it('accepts any key but one starting with "bad", and serves Turkish voices, usage and speech', async () => {
    expect(await eleven('sk_e2e').usage()).toEqual({ used: 12_400, limit: 30_000 })
    expect(await eleven('bad_key').usage()).toEqual({ error: 'bad_key' })
    expect((await eleven('sk_e2e').voices()).map((v) => v.name)).toEqual(['Ayşe', 'Mehmet'])
    expect(await eleven('sk_e2e').stt(silence(), 'tr')).toBe('Merhaba')
  })

  it('speaks the text as its bytes, so each clip is distinct, and a "quota" text hits the quota', async () => {
    const tts = await eleven('sk_e2e').tts('Merhaba', 'ayse', 'eleven_multilingual_v2')
    expect(Buffer.from(tts as Uint8Array).toString()).toBe('elevenlabs:ayse:Merhaba')
    expect(await eleven('sk_e2e').tts('quota', 'ayse', 'eleven_multilingual_v2')).toEqual({ error: 'quota' })
  })

  it('accepts a key starting with "quota" whose every clip hits the quota, so a lesson can show the fallback', async () => {
    expect(await eleven('quota_e2e').usage()).toEqual({ used: 12_400, limit: 30_000 })
    expect(await eleven('quota_e2e').tts('Merhaba', 'ayse', 'eleven_multilingual_v2')).toEqual({ error: 'quota' })
  })
})

describe('fakeGoogleTtsFetch', () => {
  const google = (key: string) => createGoogleTts({ key: () => key, fetch: fakeGoogleTtsFetch() })

  it('accepts any key but one starting with "bad", and lists two Turkish Wavenet voices', async () => {
    expect(await google('AIza-e2e').voices()).toEqual([
      { id: 'tr-TR-Wavenet-A', tier: 'wavenet', variant: 'A', gender: 'female' },
      { id: 'tr-TR-Wavenet-B', tier: 'wavenet', variant: 'B', gender: 'male' },
    ])
    expect(await google('bad-e2e').voices()).toEqual({ error: 'bad_key' })
    expect(await google('bad-e2e').tts('Merhaba', 'tr-TR-Wavenet-A', 1)).toEqual({ error: 'bad_key' })
  })

  it('speaks the voice, rate and text as its bytes, so each clip is distinct', async () => {
    const clip = await google('AIza-e2e').tts('Merhaba', 'tr-TR-Wavenet-B', 0.75)
    if ('error' in clip) throw new Error(clip.error)
    expect(Buffer.from(clip.mp3).toString()).toBe('google:tr-TR-Wavenet-B:0.75:Merhaba')
    expect(clip.paced).toBe(true)
  })

  it('a "quota" text, or any clip under a key starting with "quota", hits the quota; the key itself is accepted', async () => {
    expect(await google('AIza-e2e').tts('quota', 'tr-TR-Wavenet-A', 1)).toEqual({ error: 'quota' })
    expect(await google('quota-e2e').voices()).toHaveLength(2)
    expect(await google('quota-e2e').tts('Merhaba', 'tr-TR-Wavenet-A', 1)).toEqual({ error: 'quota' })
  })

  it('refuses a key in the url, so a regression to ?key= fails', async () => {
    const res = await fakeGoogleTtsFetch()('https://texttospeech.googleapis.com/v1/voices?languageCode=tr-TR&key=AIza-e2e', {
      headers: { 'x-goog-api-key': 'AIza-e2e' },
    })
    expect(res.status).toBe(400)
  })
})
