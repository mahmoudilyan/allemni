import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { mergeCues, normalizeTr, parseVtt } from '@allemni/core'
import type { ChunkInput, SourceNote } from '@allemni/db'

/** Relative to the app root; stands in for yt-dlp under ALLEMNI_FAKE_SOURCES=1 and in tests. */
export const FAKE_YT_DLP = 'e2e/fixtures/library/fake-yt-dlp.mjs'
export const YTDLP_TIMEOUT_MS = 30 * 60_000
/** Homebrew on Apple silicon, then on Intel. */
const INSTALLED = ['/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp']
/** The name of the app's own copy, in the folder `binDir` names. */
export const YTDLP_BIN = 'yt-dlp'
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'])
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/u
const INDEX = 'index.tsv'

/** The fake, then Homebrew's, then the copy the app downloaded into `binDir`. */
export function findYtDlp(exists: (path: string) => boolean, fake: string | null = null, binDir: string | null = null): string | null {
  return fake ?? [...INSTALLED, ...(binDir ? [join(binDir, YTDLP_BIN)] : [])].find(exists) ?? null
}

export function isYouTubeUrl(url: string): boolean {
  if (!URL.canParse(url)) return false
  const { protocol, hostname } = new URL(url)
  return (protocol === 'https:' || protocol === 'http:') && YOUTUBE_HOSTS.has(hostname)
}

/**
 * Captions only, never the video. `--ignore-config` keeps the learner's own yt-dlp config
 * (which could download media or run commands) out of it. Each listed video is printed to
 * index.tsv as `id, title, ext of a person-written caption track (empty when only automatic)`.
 */
export function YTDLP_ARGS(url: string, dir: string, auto: boolean, language: string): string[] {
  if (!isYouTubeUrl(url)) throw new RangeError(`not a YouTube url: ${url}`)
  return [
    '--ignore-config',
    '--skip-download',
    '--write-subs',
    ...(auto ? ['--write-auto-subs'] : []),
    '--sub-langs', language,
    '--sub-format', 'vtt',
    '--ignore-errors',
    '--no-progress',
    '--playlist-items', ':200',
    '--sleep-requests', '1',
    '-o', join(dir, '%(id)s.%(ext)s'),
    '--print-to-file', `%(id)s\t%(title)s\t%(subtitles.${language}.0.ext|)s`, join(dir, INDEX),
    '--',
    url,
  ]
}

/** No shell, output discarded but stderr's tail. A run that could not start, timed out or was aborted reports -1. */
export function runYtDlp(
  cmd: string,
  args: string[],
  opts: { timeoutMs?: number; signal?: AbortSignal },
): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      shell: false,
      stdio: ['ignore', 'ignore', 'pipe'],
      timeout: opts.timeoutMs ?? YTDLP_TIMEOUT_MS,
      killSignal: 'SIGKILL',
      signal: opts.signal,
    })
    let stderr = ''
    let settled = false
    const finish = (code: number) => {
      if (settled) return
      settled = true
      resolve({ code, stderr })
    }
    child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr = (stderr + d).slice(-4096)))
    child.on('error', () => finish(-1))
    child.on('close', (code) => finish(code ?? -1))
  })
}

export interface CaptionImport {
  note: SourceNote
  chunks: ChunkInput[]
}

/** Reads what a yt-dlp run left in `dir`, whatever its exit code: one chunk per merged caption window. */
export async function importCaptions(dir: string, language: string): Promise<CaptionImport> {
  const videos = parseIndex((await readIfExists(join(dir, INDEX))) ?? '')
  const chunks: ChunkInput[] = []
  let withCaptions = 0
  for (const v of videos) {
    if (!VIDEO_ID.test(v.id)) continue
    const vtt = await readIfExists(join(dir, `${v.id}.${language}.vtt`))
    const windows = vtt ? mergeCues(parseVtt(vtt)) : []
    if (windows.length === 0) continue
    withCaptions++
    for (const w of windows) {
      chunks.push({
        ord: chunks.length,
        text: w.text,
        norm: normalizeTr(w.text),
        meta: { videoId: v.id, title: v.title, startMs: w.startMs, endMs: w.endMs, auto: !v.manual },
      })
    }
  }
  return { note: { listed: videos.length, withCaptions }, chunks }
}

function parseIndex(tsv: string): { id: string; title: string; manual: boolean }[] {
  const videos = new Map<string, { id: string; title: string; manual: boolean }>()
  for (const line of tsv.split('\n')) {
    const [id = '', ...rest] = line.split('\t')
    if (!id) continue
    const manual = rest.length > 1 && rest.at(-1) !== ''
    videos.set(id, { id, title: rest.slice(0, Math.max(1, rest.length - 1)).join('\t'), manual })
  }
  return [...videos.values()]
}

async function readIfExists(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}
