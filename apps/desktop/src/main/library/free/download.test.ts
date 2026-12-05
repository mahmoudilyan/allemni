import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bz2Lines, downloadTo, type Fetch, fixtureFetch, ImportFailure, streamLines } from './download'

const FIXTURES = join(import.meta.dirname, '../../../../e2e/fixtures/library')
const TATOEBA = 'https://downloads.tatoeba.org/exports/per_language/tur/tur_sentences.tsv.bz2'

const tempDir = () => mkdtemp(join(tmpdir(), 'allemni-free-'))

async function collect(lines: AsyncIterable<string>): Promise<string[]> {
  const out: string[] = []
  for await (const line of lines) out.push(line)
  return out
}

async function failure(p: Promise<unknown>): Promise<string> {
  const error = await p.then(() => null, (e: unknown) => e)
  expect(error).toBeInstanceOf(ImportFailure)
  return (error as ImportFailure).reason
}

describe('downloadTo', () => {
  it('streams an allowed file into place and reports progress', async () => {
    const dir = await tempDir()
    const progress: number[] = []
    const file = join(dir, 'tur.tsv.bz2')
    await downloadTo(fixtureFetch(FIXTURES), TATOEBA, file, { signal: new AbortController().signal, onProgress: (done) => progress.push(done) })
    expect(await readFile(file)).toEqual(await readFile(join(FIXTURES, 'tur_sentences.tsv.bz2')))
    expect(progress.at(-1)).toBe((await readFile(file)).byteLength)
    expect(await readdir(dir)).toEqual(['tur.tsv.bz2'])
  })

  it('refuses a host outside the allowlist without fetching', async () => {
    let calls = 0
    const fetch: Fetch = async () => (calls++, new Response('x'))
    const dir = await tempDir()
    for (const url of ['https://evil.example/tur_sentences.tsv.bz2', 'http://downloads.tatoeba.org/x', 'file:///etc/passwd']) {
      expect(await failure(downloadTo(fetch, url, join(dir, 'x'), { signal: new AbortController().signal }))).toBe('not_allowed')
    }
    expect(calls).toBe(0)
  })

  it('refuses a redirect that lands on another host', async () => {
    const fetch: Fetch = async () => Object.defineProperty(new Response('x'), 'url', { value: 'https://evil.example/x' })
    const dir = await tempDir()
    expect(await failure(downloadTo(fetch, TATOEBA, join(dir, 'x'), { signal: new AbortController().signal }))).toBe('not_allowed')
    expect(await readdir(dir)).toEqual([])
  })

  it('a cancel or a dropped connection leaves no file behind', async () => {
    const dir = await tempDir()
    const controller = new AbortController()
    const stalls: Fetch = async () =>
      new Response(new ReadableStream({ start: (c) => (c.enqueue(new Uint8Array(10)), controller.abort()) }))
    expect(await failure(downloadTo(stalls, TATOEBA, join(dir, 'a'), { signal: controller.signal }))).toBe('cancelled')

    const drops: Fetch = async () =>
      new Response(new ReadableStream({ start: (c) => (c.enqueue(new Uint8Array(10)), c.error(new TypeError('socket hang up'))) }))
    expect(await failure(downloadTo(drops, TATOEBA, join(dir, 'b'), { signal: new AbortController().signal }))).toBe('network')

    const offline: Fetch = async () => Promise.reject(new TypeError('fetch failed'))
    expect(await failure(downloadTo(offline, TATOEBA, join(dir, 'c'), { signal: new AbortController().signal }))).toBe('network')
    expect(await readdir(dir)).toEqual([])
  })

  it('a missing fixture is a 404, so it fails as network', async () => {
    const dir = await tempDir()
    const url = 'https://downloads.tatoeba.org/exports/nope.bz2'
    expect(await failure(downloadTo(fixtureFetch(FIXTURES), url, join(dir, 'x'), { signal: new AbortController().signal }))).toBe('network')
    expect(existsSync(join(dir, 'x'))).toBe(false)
  })
})

describe('line readers', () => {
  it('bz2Lines decompresses with the system bzip2', async () => {
    const lines = await collect(bz2Lines(join(FIXTURES, 'tur_sentences.tsv.bz2')))
    expect(lines).toHaveLength(20)
    expect(lines[0]).toBe('1001\ttur\tEvde kimse yok.')
  })

  it('bz2Lines rejects a file that is not bzip2', async () => {
    expect(await failure(collect(bz2Lines(join(FIXTURES, 'tr_50k.txt'))))).toBe('bad_data')
  })

  it('streamLines splits across chunk boundaries and keeps a last line without a newline', async () => {
    const enc = new TextEncoder()
    const chunks = async function* () {
      yield enc.encode('bir\niki üç')
      yield enc.encode('\r\ndört')
    }
    expect(await collect(streamLines(chunks()))).toEqual(['bir', 'iki üç', 'dört'])
  })
})
