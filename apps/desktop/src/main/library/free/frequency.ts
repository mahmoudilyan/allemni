import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { normalizeTr } from '@allemni/core'
import { upsertLexicon } from '@allemni/db'
import { downloadTo, type ImportJob, ImportFailure } from './download'

export const FREQUENCY_FILE = {
  url: 'https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/tr/tr_50k.txt',
  bytes: 711_935,
}

/** `word count` per line, most frequent first, so the rank is the line number. Returns the number of words. */
export async function importFrequency(job: ImportJob): Promise<number> {
  const file = join(job.workDir, 'tr_50k.txt')
  await downloadTo(job.fetch, FREQUENCY_FILE.url, file, {
    signal: job.signal,
    expectBytes: FREQUENCY_FILE.bytes,
    onProgress: (done, total) => job.progress('download', done, total),
  })
  const seen = new Set<string>()
  const rows: { word: string; rank: number }[] = []
  for (const [i, line] of (await readFile(file, 'utf8')).split('\n').entries()) {
    const word = normalizeTr(line.split(' ')[0] ?? '')
    if (word === '' || seen.has(word)) continue
    seen.add(word)
    rows.push({ word, rank: i + 1 })
  }
  if (rows.length === 0) throw new ImportFailure('bad_data', 'the word list is empty')
  if (job.signal.aborted) throw new ImportFailure('cancelled')
  await upsertLexicon(job.db, 'tr', rows)
  return rows.length
}
