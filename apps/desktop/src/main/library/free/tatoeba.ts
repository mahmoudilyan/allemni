import { join } from 'node:path'
import { normalizeTr } from '@allemni/core'
import { type ChunkInput, insertChunks } from '@allemni/db'
import { bz2Lines, downloadTo, type ImportJob, ImportFailure } from './download'

const BASE = 'https://downloads.tatoeba.org/exports/per_language'

/** Turkish sentences, their English and Arabic links and translations, and which ones have audio. Sizes as of 2026-11-12. */
export const TATOEBA_FILES = {
  tur: { url: `${BASE}/tur/tur_sentences.tsv.bz2`, bytes: 8_588_542 },
  turEng: { url: `${BASE}/tur/tur-eng_links.tsv.bz2`, bytes: 4_224_923 },
  turAra: { url: `${BASE}/tur/tur-ara_links.tsv.bz2`, bytes: 16_184 },
  eng: { url: `${BASE}/eng/eng_sentences.tsv.bz2`, bytes: 24_933_870 },
  ara: { url: `${BASE}/ara/ara_sentences.tsv.bz2`, bytes: 770_922 },
  audio: { url: `${BASE}/tur/tur_sentences_with_audio.tsv.bz2`, bytes: 6_648 },
} as const

type FileKey = keyof typeof TATOEBA_FILES

export const TATOEBA_BYTES = Object.values(TATOEBA_FILES).reduce((sum, f) => sum + f.bytes, 0)

/** Audio files play from Tatoeba itself on first use; `audioId` is from the audio list. */
export const tatoebaAudioUrl = (audioId: number): string => `https://tatoeba.org/audio/download/${audioId}`

export interface TatoebaMeta {
  tatoebaId: number
  translations: { en?: string; ar?: string }
  audio: boolean
  audioId: number | null
}

const BATCH = 2_000

/** Each tab-separated line as its first two numeric ids, or skipped when it has none. */
async function* idPairs(file: string): AsyncGenerator<[number, number, string[]]> {
  for await (const line of bz2Lines(file)) {
    const cols = line.split('\t')
    const a = Number(cols[0])
    const b = Number(cols[1])
    if (Number.isSafeInteger(a) && Number.isSafeInteger(b)) yield [a, b, cols]
  }
}

/** `turId → otherId`, keeping the first link of each Turkish sentence. */
async function firstLinks(file: string): Promise<Map<number, number>> {
  const links = new Map<number, number>()
  for await (const [tur, other] of idPairs(file)) if (!links.has(tur)) links.set(tur, other)
  return links
}

/** Texts of the sentences `wanted` asks for; a sentence file is `id \t lang \t text`. */
async function textsOf(file: string, wanted: Set<number>): Promise<Map<number, string>> {
  const texts = new Map<number, string>()
  for await (const line of bz2Lines(file)) {
    const [id, , text] = line.split('\t')
    if (text !== undefined && wanted.has(Number(id))) texts.set(Number(id), text)
  }
  return texts
}

/** Downloads every file first (one size, one progress bar), then imports. Returns the number of sentences. */
export async function importTatoeba(job: ImportJob): Promise<number> {
  const files = {} as Record<FileKey, string>
  let before = 0
  for (const [key, { url, bytes }] of Object.entries(TATOEBA_FILES) as [FileKey, (typeof TATOEBA_FILES)[FileKey]][]) {
    files[key] = join(job.workDir, `${key}.tsv.bz2`)
    await downloadTo(job.fetch, url, files[key], {
      signal: job.signal,
      expectBytes: bytes,
      onProgress: (done) => job.progress('download', before + done, TATOEBA_BYTES),
    })
    before += bytes
  }

  const eng = await firstLinks(files.turEng)
  const ara = await firstLinks(files.turAra)
  const engTexts = await textsOf(files.eng, new Set(eng.values()))
  const araTexts = await textsOf(files.ara, new Set(ara.values()))
  const audio = new Map<number, number>()
  for await (const [sentence, audioId] of idPairs(files.audio)) if (!audio.has(sentence)) audio.set(sentence, audioId)

  let batch: ChunkInput[] = []
  let ord = 0
  const flush = async () => {
    if (job.signal.aborted) throw new ImportFailure('cancelled')
    await insertChunks(job.db, job.sourceId, batch)
    job.progress('parse', ord, 0)
    batch = []
  }
  for await (const line of bz2Lines(files.tur)) {
    const [rawId, , text] = line.split('\t')
    const id = Number(rawId)
    if (text === undefined || !Number.isSafeInteger(id) || normalizeTr(text) === '') continue
    const en = engTexts.get(eng.get(id) ?? -1)
    const ar = araTexts.get(ara.get(id) ?? -1)
    const audioId = audio.get(id) ?? null
    const meta: TatoebaMeta = { tatoebaId: id, translations: { ...(en && { en }), ...(ar && { ar }) }, audio: audioId !== null, audioId }
    batch.push({ ord: ord++, text, norm: normalizeTr(text), meta: { ...meta } })
    if (batch.length === BATCH) await flush()
  }
  await flush()
  return ord
}
