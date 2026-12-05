import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Runner } from '../proc'
import { createStt, findWhisper, MODEL, scribe, sttOrder, WHISPER_ARGS } from './stt'

const WHISPER = '/opt/homebrew/bin/whisper-cli'

/** 16 kHz mono 16-bit PCM of silence. */
function wav16k(seconds: number): Uint8Array {
  const dataBytes = 16000 * seconds * 2
  const buf = new Uint8Array(44 + dataBytes)
  const v = new DataView(buf.buffer)
  const ascii = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  ascii(0, 'RIFF')
  v.setUint32(4, 36 + dataBytes, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, 16000, true)
  v.setUint32(28, 32000, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  ascii(36, 'data')
  v.setUint32(40, dataBytes, true)
  return buf
}

type Call = { cmd: string; args: string[] }

function fakeRunner(reply: { stdout?: string; code?: number } = {}) {
  const calls: Call[] = []
  const runner: Runner = async (cmd, args) => {
    calls.push({ cmd, args })
    return { stdout: reply.stdout ?? '', stderr: '', code: reply.code ?? 0 }
  }
  return { runner, calls }
}

function chunkedResponse(chunks: Uint8Array[], onPull?: (i: number) => void): Response {
  let i = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      onPull?.(i)
      const chunk = chunks[i++]
      if (chunk) controller.enqueue(chunk)
      else controller.close()
    },
  })
  const total = chunks.reduce((n, c) => n + c.length, 0)
  return new Response(body, { headers: { 'content-length': String(total) } })
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

let modelDir: string
let tmpDir: string

beforeEach(async () => {
  modelDir = await mkdtemp(join(tmpdir(), 'allemni-stt-models-'))
  tmpDir = await mkdtemp(join(tmpdir(), 'allemni-stt-tmp-'))
})

function stt(o: { whisper?: boolean; model?: boolean; runner?: Runner; fetch?: (url: string, init: { signal: AbortSignal }) => Promise<Response>; expect?: { sha256: string; bytes: number } } = {}) {
  const modelPath = join(modelDir, MODEL.file)
  return createStt({
    runner: o.runner ?? fakeRunner().runner,
    exists: (p) => (p === WHISPER ? o.whisper ?? true : p === modelPath ? (o.model ?? true) || existsSync(p) : existsSync(p)),
    modelDir,
    tmpDir,
    fetch: o.fetch ?? (() => Promise.reject(new Error('no network in tests'))),
    model: o.expect ? { ...MODEL, ...o.expect } : MODEL,
  })
}

describe('MODEL', () => {
  it('pins the small q5_1 model from the Git LFS pointer', () => {
    expect(MODEL.file).toBe('ggml-small-q5_1.bin')
    expect(MODEL.url).toBe('https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin')
    expect(MODEL.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(MODEL.bytes).toBeGreaterThan(100_000_000)
  })
})

describe('findWhisper', () => {
  it('prefers the Apple Silicon Homebrew path, then the Intel one', () => {
    expect(findWhisper(() => true)).toBe('/opt/homebrew/bin/whisper-cli')
    expect(findWhisper((p) => p === '/usr/local/bin/whisper-cli')).toBe('/usr/local/bin/whisper-cli')
    expect(findWhisper(() => false)).toBeNull()
  })
})

describe('status', () => {
  it('reports what is missing', () => {
    expect(stt({ whisper: false }).status()).toBe('not_installed')
    expect(stt({ model: false }).status()).toBe('model_missing')
    expect(stt().status()).toBe('ready')
  })
})

describe('transcribe', () => {
  it('runs whisper-cli on a temp WAV and returns the trimmed text', async () => {
    const { runner, calls } = fakeRunner({ stdout: '\n Merhaba, nasılsın?\n' })
    const res = await stt({ runner }).transcribe(wav16k(1), 'tr')

    expect(res).toEqual({ text: 'Merhaba, nasılsın?' })
    expect(calls).toHaveLength(1)
    const [call] = calls
    if (!call) throw new Error('whisper-cli was not called')
    const wavPath = String(call.args[call.args.indexOf('-f') + 1])
    expect(call.cmd).toBe(WHISPER)
    expect(call.args).toEqual(WHISPER_ARGS(join(modelDir, MODEL.file), 'tr', wavPath))
    expect(wavPath.startsWith(tmpDir)).toBe(true)
    expect(await readdir(tmpDir)).toEqual([])
  })

  it('passes model, language and file with timestamps and logs off', () => {
    expect(WHISPER_ARGS('/m.bin', 'tr', '/t/a.wav')).toEqual(['-m', '/m.bin', '-l', 'tr', '-f', '/t/a.wav', '--no-timestamps', '--no-prints'])
  })

  it.each([
    ['[BLANK_AUDIO]', ''],
    [' (music)\n[MUSIC] ', ''],
    ['[Müzik] Merhaba\n dünya (gülüyor)', 'Merhaba dünya'],
  ])('drops non-speech tags from %j', async (stdout, text) => {
    const { runner } = fakeRunner({ stdout })
    expect(await stt({ runner }).transcribe(wav16k(1), 'tr')).toEqual({ text })
  })

  it('rejects a bad WAV without running anything', async () => {
    const { runner, calls } = fakeRunner()
    expect(await stt({ runner }).transcribe(new Uint8Array([1, 2, 3]), 'tr')).toEqual({ error: 'bad_audio' })
    expect(calls).toEqual([])
    expect(await readdir(tmpDir)).toEqual([])
  })

  it('is not_ready without whisper or the model', async () => {
    const { runner, calls } = fakeRunner()
    expect(await stt({ runner, whisper: false }).transcribe(wav16k(1), 'tr')).toEqual({ error: 'not_ready' })
    expect(await stt({ runner, model: false }).transcribe(wav16k(1), 'tr')).toEqual({ error: 'not_ready' })
    expect(calls).toEqual([])
  })

  it('never puts a language that looks like an option into argv', async () => {
    const { runner, calls } = fakeRunner()
    expect(await stt({ runner }).transcribe(wav16k(1), '-h')).toEqual({ error: 'failed' })
    expect(calls).toEqual([])
  })

  it('fails on a non-zero exit and cleans up', async () => {
    const { runner } = fakeRunner({ code: 1, stdout: 'partial' })
    expect(await stt({ runner }).transcribe(wav16k(1), 'tr')).toEqual({ error: 'failed' })
    expect(await readdir(tmpDir)).toEqual([])
  })

  it('fails when the runner throws and cleans up', async () => {
    const runner: Runner = () => Promise.reject(new Error('spawn ENOENT'))
    expect(await stt({ runner }).transcribe(wav16k(1), 'tr')).toEqual({ error: 'failed' })
    expect(await readdir(tmpDir)).toEqual([])
  })
})

describe('downloadModel', () => {
  const bytes = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])]
  const good = { sha256: sha256(new Uint8Array([1, 2, 3, 4, 5])), bytes: 5 }

  it('streams to .part, verifies the hash and renames', async () => {
    const urls: string[] = []
    const progress: [number, number][] = []
    const s = stt({
      model: false,
      expect: good,
      fetch: async (url) => (urls.push(url), chunkedResponse(bytes)),
    })
    expect(await s.downloadModel((d, t) => progress.push([d, t]), new AbortController().signal)).toBe('ok')

    expect(urls).toEqual([MODEL.url])
    expect(progress).toEqual([[3, 5], [5, 5]])
    expect([...(await readFile(join(modelDir, MODEL.file)))]).toEqual([1, 2, 3, 4, 5])
    expect(await readdir(modelDir)).toEqual([MODEL.file])
    expect(s.status()).toBe('ready')
  })

  it('keeps nothing when the hash does not match', async () => {
    const s = stt({ model: false, expect: { sha256: '0'.repeat(64), bytes: 5 }, fetch: async () => chunkedResponse(bytes) })
    expect(await s.downloadModel(() => {}, new AbortController().signal)).toBe('checksum_mismatch')
    expect(await readdir(modelDir)).toEqual([])
    expect(s.status()).toBe('model_missing')
  })

  it('stops and removes .part when aborted mid-stream', async () => {
    const ac = new AbortController()
    const s = stt({ model: false, expect: good, fetch: async () => chunkedResponse(bytes, (i) => i === 1 && ac.abort()) })
    expect(await s.downloadModel(() => {}, ac.signal)).toBe('aborted')
    expect(await readdir(modelDir)).toEqual([])
  })

  it('fails on an HTTP error or a network error', async () => {
    const http = stt({ model: false, expect: good, fetch: async () => new Response('nope', { status: 404 }) })
    expect(await http.downloadModel(() => {}, new AbortController().signal)).toBe('failed')
    const net = stt({ model: false, expect: good, fetch: () => Promise.reject(new TypeError('fetch failed')) })
    expect(await net.downloadModel(() => {}, new AbortController().signal)).toBe('failed')
    expect(await readdir(modelDir)).toEqual([])
  })

  it('reports downloading while in flight and refuses a second download', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const s = stt({ model: false, expect: good, fetch: async () => (await gate, chunkedResponse(bytes)) })
    const first = s.downloadModel(() => {}, new AbortController().signal)
    expect(s.status()).toBe('downloading')
    expect(await s.downloadModel(() => {}, new AbortController().signal)).toBe('failed')
    release()
    expect(await first).toBe('ok')
    expect(s.status()).toBe('ready')
  })
})

describe('sttOrder', () => {
  it('tries the learner’s choice first and the other provider as a backup', () => {
    expect(sttOrder('whisper', { whisper: true, elevenlabs: true })).toEqual(['whisper', 'elevenlabs'])
    expect(sttOrder('elevenlabs', { whisper: true, elevenlabs: true })).toEqual(['elevenlabs', 'whisper'])
  })

  it('leaves out a provider that cannot run now', () => {
    expect(sttOrder('whisper', { whisper: false, elevenlabs: true })).toEqual(['elevenlabs'])
    expect(sttOrder('elevenlabs', { whisper: true, elevenlabs: false })).toEqual(['whisper'])
    expect(sttOrder('whisper', { whisper: false, elevenlabs: false })).toEqual([])
  })
})

describe('scribe', () => {
  it('sends a valid WAV to ElevenLabs and returns the text', async () => {
    const stt = vi.fn(async () => 'Bir çay lütfen')
    expect(await scribe({ stt })(wav16k(1), 'tr')).toEqual({ text: 'Bir çay lütfen' })
    expect(stt).toHaveBeenCalledWith(expect.any(Uint8Array), 'tr')
  })

  it('rejects a bad WAV without sending it', async () => {
    const stt = vi.fn(async () => 'never')
    expect(await scribe({ stt })(new Uint8Array([1, 2, 3]), 'tr')).toEqual({ error: 'bad_audio' })
    expect(stt).not.toHaveBeenCalled()
  })

  it.each([
    ['no_key', 'not_ready'],
    ['bad_key', 'bad_key'],
    ['quota', 'quota'],
    ['offline', 'offline'],
    ['failed', 'failed'],
  ] as const)('ElevenLabs %s is reported as %s', async (error, reported) => {
    expect(await scribe({ stt: async () => ({ error }) })(wav16k(1), 'tr')).toEqual({ error: reported })
  })
})
