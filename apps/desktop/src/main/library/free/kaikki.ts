import { normalizeTr } from '@allemni/core'
import { type DictionaryInput, insertDictionary } from '@allemni/db'
import { type ImportJob, ImportFailure, openStream, readBody, streamLines } from './download'

export const KAIKKI_FILE = { url: 'https://kaikki.org/dictionary/Turkish/kaikki.org-dictionary-Turkish.jsonl', bytes: 462_889_173 }

const BATCH = 5_000
const MAX_GLOSSES = 3
const MAX_FORMS = 20
/** Kaikki lists its declension-table markers as forms; they are not words. */
const NOT_A_FORM = new Set(['table-tags', 'inflection-template'])

interface KaikkiLine {
  word?: unknown
  pos?: unknown
  senses?: { glosses?: unknown }[]
  forms?: { form?: unknown; tags?: unknown }[]
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [])

/** One JSONL line as a dictionary row; null for a line without a word or a gloss. */
export function parseKaikkiLine(line: string): DictionaryInput | null {
  let entry: KaikkiLine
  try {
    entry = JSON.parse(line) as KaikkiLine
  } catch {
    return null
  }
  if (typeof entry.word !== 'string' || typeof entry.pos !== 'string') return null
  const norm = normalizeTr(entry.word)
  const glosses = [...new Set((entry.senses ?? []).flatMap((s) => strings(s.glosses).slice(0, 1)))].slice(0, MAX_GLOSSES)
  if (norm === '' || glosses.length === 0) return null
  const forms = (entry.forms ?? [])
    .filter((f) => typeof f.form === 'string' && !strings(f.tags).some((t) => NOT_A_FORM.has(t)))
    .map((f) => normalizeTr(f.form as string))
  return { lang: 'tr', word: entry.word, norm, pos: entry.pos, glosses, forms: [...new Set(forms)].filter((f) => f !== '' && f !== norm).slice(0, MAX_FORMS) }
}

/** Streams the dictionary line by line without saving the file. Returns the number of entries. */
export async function importKaikki(job: ImportJob): Promise<number> {
  const { body, total } = await openStream(job.fetch, KAIKKI_FILE.url, job.signal)
  let bytes = 0
  const counted = async function* () {
    for await (const chunk of readBody(body, job.signal)) {
      bytes += chunk.byteLength
      yield chunk
    }
  }
  let rows: DictionaryInput[] = []
  let lines = 0
  let entries = 0
  for await (const line of streamLines(counted())) {
    const row = parseKaikkiLine(line)
    if (row) rows.push(row)
    if (++lines % BATCH !== 0) continue
    await insertDictionary(job.db, rows)
    entries += rows.length
    rows = []
    job.progress('download', bytes, total ?? KAIKKI_FILE.bytes)
  }
  await insertDictionary(job.db, rows)
  entries += rows.length
  if (entries === 0) throw new ImportFailure('bad_data', 'the dictionary is empty')
  return entries
}
