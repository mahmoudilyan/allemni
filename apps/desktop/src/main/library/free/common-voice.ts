import { createReadStream } from 'node:fs'
import { join } from 'node:path'
import { normalizeTr } from '@allemni/core'
import { type ChunkInput, type Db, insertChunks } from '@allemni/db'
import { ImportFailure, streamLines } from './download'

const BATCH = 2_000

/** The extracted `cv-corpus-…/<lang>` folder holds `validated.tsv` and the `clips/` it names. */
export const validatedTsv = (folder: string): string => join(folder, 'validated.tsv')

/** Indexes the validated sentences in place; nothing is copied off the corpus (its terms forbid re-hosting). */
export async function importCommonVoice(db: Db, sourceId: string, folder: string): Promise<number> {
  let columns: { path: number; sentence: number } | null = null
  let batch: ChunkInput[] = []
  let ord = 0
  for await (const line of streamLines(createReadStream(validatedTsv(folder)))) {
    const cols = line.split('\t')
    if (!columns) {
      columns = { path: cols.indexOf('path'), sentence: cols.indexOf('sentence') }
      if (columns.path < 0 || columns.sentence < 0) throw new ImportFailure('bad_data', 'validated.tsv has no path or sentence column')
      continue
    }
    const clip = cols[columns.path]
    const text = cols[columns.sentence]?.trim()
    if (!clip || !text || normalizeTr(text) === '') continue
    batch.push({ ord: ord++, text, norm: normalizeTr(text), meta: { clip } })
    if (batch.length === BATCH) {
      await insertChunks(db, sourceId, batch)
      batch = []
    }
  }
  await insertChunks(db, sourceId, batch)
  return ord
}
