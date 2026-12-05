import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FAKE_YT_DLP, findYtDlp, importCaptions, runYtDlp, YTDLP_ARGS } from './youtube'

const fake = join(import.meta.dirname, '../../..', FAKE_YT_DLP)

const tempDir = () => mkdtemp(join(tmpdir(), 'allemni-yt-'))

async function fakeRun(url: string, auto: boolean) {
  const dir = await tempDir()
  const { code } = await runYtDlp(fake, YTDLP_ARGS(url, dir, auto, 'tr'), {})
  return { code, ...(await importCaptions(dir, 'tr')) }
}

describe('YTDLP_ARGS', () => {
  it('fetches captions only, never runs a command, and keeps the url after --', () => {
    const args = YTDLP_ARGS('https://www.youtube.com/@kanal', '/tmp/x', false, 'tr')
    expect(args).toContain('--skip-download')
    expect(args).toContain('--ignore-config')
    expect(args).not.toContain('--exec')
    expect(args).not.toContain('--write-auto-subs')
    expect(args.slice(-2)).toEqual(['--', 'https://www.youtube.com/@kanal'])
    expect(YTDLP_ARGS('https://youtu.be/evdeKimse01', '/tmp/x', true, 'tr')).toContain('--write-auto-subs')
  })

  it('refuses anything that is not a YouTube url', () => {
    for (const url of ['https://example.com/watch?v=evdeKimse01', 'file:///etc/passwd', 'https://youtube.com.evil.test/x', '--exec=rm']) {
      expect(() => YTDLP_ARGS(url, '/tmp/x', false, 'tr')).toThrow(RangeError)
    }
  })
})

describe('findYtDlp', () => {
  it('prefers Homebrew on Apple silicon, then Intel, and the fake when given', () => {
    expect(findYtDlp((p) => p === '/usr/local/bin/yt-dlp')).toBe('/usr/local/bin/yt-dlp')
    expect(findYtDlp(() => true)).toBe('/opt/homebrew/bin/yt-dlp')
    expect(findYtDlp(() => false)).toBeNull()
    expect(findYtDlp(() => false, fake)).toBe(fake)
  })

  it("falls back to the app's own copy, after Homebrew", () => {
    expect(findYtDlp((p) => p === '/data/bin/yt-dlp', null, '/data/bin')).toBe('/data/bin/yt-dlp')
    expect(findYtDlp(() => true, null, '/data/bin')).toBe('/opt/homebrew/bin/yt-dlp')
    expect(findYtDlp(() => false, null, '/data/bin')).toBeNull()
  })
})

describe('importCaptions (Review Focus 4)', () => {
  it('indexes the videos that had captions and counts the ones listed', async () => {
    const run = await fakeRun('https://www.youtube.com/@kanal', false)
    expect(run.code).toBe(0)
    expect(run.note).toEqual({ listed: 3, withCaptions: 2 })
    expect(run.chunks.map((c) => c.text)).toEqual([
      'Merhaba, hoş geldiniz.',
      'Evde kimse yok.',
      'Otobüs geç geldi. Durakta kimse beklemiyordu.',
    ])
    expect(run.chunks.map((c) => c.ord)).toEqual([0, 1, 2])
    expect(run.chunks[1]).toMatchObject({
      norm: 'evde kimse yok',
      meta: { videoId: 'evdeKimse01', title: 'Evde kimse yok', startMs: 20_000, endMs: 22_500, auto: false },
    })
  })

  it('keeps what a run that failed part-way managed to write', async () => {
    const run = await fakeRun('https://www.youtube.com/@partial', false)
    expect(run.code).toBe(1)
    expect(run.note).toEqual({ listed: 3, withCaptions: 2 })
  })

  it('a run that wrote nothing imports nothing', async () => {
    const run = await fakeRun('https://www.youtube.com/@broken', false)
    expect(run.code).toBe(1)
    expect(run.note).toEqual({ listed: 0, withCaptions: 0 })
    expect(run.chunks).toEqual([])
  })

  it('marks automatic captions, which exist only when they were asked for', async () => {
    expect((await fakeRun('https://www.youtube.com/@auto', false)).note).toEqual({ listed: 1, withCaptions: 0 })
    const run = await fakeRun('https://www.youtube.com/@auto', true)
    expect(run.note).toEqual({ listed: 1, withCaptions: 1 })
    expect(run.chunks).toHaveLength(1)
    expect(run.chunks[0]?.text).toBe('bugün kimse gelmedi yarın gelirler')
    expect(run.chunks[0]?.meta).toMatchObject({ videoId: 'autoOnly004', auto: true })
  })

  it("a suggested channel, named by its /channel/ id, has the first lesson's words, so the e2e lesson finds a clip", async () => {
    const run = await fakeRun('https://www.youtube.com/channel/UCydif81Rttd1N9MSGAGt3lA/videos', false)
    expect(run.note).toEqual({ listed: 1, withCaptions: 1 })
    expect(run.chunks.map((c) => c.text)).toEqual(['Bir çay, lütfen. Bu cami çok eski.'])
  })

  it('skips a video whose id is not a YouTube id', async () => {
    const dir = await tempDir()
    await writeFile(join(dir, 'index.tsv'), '../../etc\tEscape\tvtt\nevdeKimse01\tEvde\tvtt\n')
    await writeFile(join(dir, 'evdeKimse01.tr.vtt'), 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nEvde.\n')
    const run = await importCaptions(dir, 'tr')
    expect(run.note).toEqual({ listed: 2, withCaptions: 1 })
    expect(run.chunks.map((c) => c.meta['videoId'])).toEqual(['evdeKimse01'])
  })
})

describe('runYtDlp', () => {
  it('reports -1 when the program cannot start', async () => {
    expect((await runYtDlp('/nonexistent/yt-dlp', ['--version'], {})).code).toBe(-1)
  })
})
