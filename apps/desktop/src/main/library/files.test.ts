import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ApiError } from '@allemni/contract'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readFileText } from './files'

const FIXTURES = join(import.meta.dirname, '../../../e2e/fixtures/library')

async function rejection(p: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await p.then(() => null, (e: unknown) => e)
  if (!(error instanceof ApiError)) throw new Error(`expected ApiError, got ${String(error)}`)
  return error
}

describe('readFileText', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'allemni-files-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('reads markdown as UTF-8, titled by the file name', async () => {
    const file = await readFileText(join(FIXTURES, 'notes.md'))
    expect(file.title).toBe('notes')
    expect(file.text).toContain('Evde kimse yok. Evler büyük.')
    expect(file.text).toContain("İstanbul'da")
  })

  it('reads captions as their spoken lines, without timings', async () => {
    const vtt = await readFileText(join(FIXTURES, 'lesson.vtt'))
    expect(vtt.text).toBe('Merhaba, nasılsınız? Bugün hava çok güzel.')
    const srt = await readFileText(join(FIXTURES, 'lesson.srt'))
    expect(srt.text).toBe('Günaydın, kahve ister misiniz? Evet, bir kahve lütfen.')
  })

  it('reads a pdf page by page', async () => {
    const pdf = await readFileText(join(FIXTURES, 'cafe.pdf'))
    expect(pdf.pages).toHaveLength(1)
    expect(pdf.text).toContain('Bir kahve lutfen.')
  })

  it('rejects a file over 20 MB before reading it', async () => {
    const big = join(dir, 'big.txt')
    await writeFile(big, '')
    await truncate(big, 21 * 1024 * 1024)
    const error = await rejection(readFileText(big))
    expect(error).toMatchObject({ code: 'invalid_input', message: 'too_large' })
  })

  it('rejects a file type it cannot read', async () => {
    const doc = join(dir, 'notes.docx')
    await writeFile(doc, 'x')
    expect(await rejection(readFileText(doc))).toMatchObject({ code: 'invalid_input', message: 'unsupported_file' })
  })
})
