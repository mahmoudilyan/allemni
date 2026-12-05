import { readFile, stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { ApiError } from '@allemni/contract'
import { parseVtt } from '@allemni/core'
import { extractText } from 'unpdf'

export const MAX_FILE_BYTES = 20 * 1024 * 1024
export const FILE_EXTENSIONS = ['txt', 'md', 'srt', 'vtt', 'pdf'] as const

type Extension = (typeof FILE_EXTENSIONS)[number]

/** `pages` only for a pdf, one string per page, so chunks can point back at their page. */
export interface FileText {
  title: string
  text: string
  pages?: string[]
}

const READERS: Record<Extension, (bytes: Buffer) => Promise<Omit<FileText, 'title'>>> = {
  txt: async (bytes) => ({ text: bytes.toString('utf8') }),
  md: async (bytes) => ({ text: bytes.toString('utf8') }),
  vtt: async (bytes) => ({ text: captionText(bytes.toString('utf8')) }),
  // SRT is VTT with commas in its timings.
  srt: async (bytes) => ({ text: captionText(bytes.toString('utf8').replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/gu, '$1.$2')) }),
  pdf: async (bytes) => {
    const { text: pages } = await extractText(new Uint8Array(bytes))
    return { text: pages.join('\n\n'), pages }
  },
}

/** The size is checked before any byte is read. */
export async function readFileText(path: string): Promise<FileText> {
  const ext = extname(path).slice(1).toLowerCase()
  if (!isExtension(ext)) throw new ApiError('invalid_input', 'unsupported_file')
  if ((await stat(path)).size > MAX_FILE_BYTES) throw new ApiError('invalid_input', 'too_large')
  const read = await READERS[ext](await readFile(path))
  return { title: basename(path, extname(path)), ...read }
}

function isExtension(ext: string): ext is Extension {
  return (FILE_EXTENSIONS as readonly string[]).includes(ext)
}

function captionText(vtt: string): string {
  return parseVtt(vtt).map((c) => c.text).join(' ')
}
