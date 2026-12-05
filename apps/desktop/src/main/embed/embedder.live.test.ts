import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { withPrefix } from './embedder'
import { downloadModel, MODEL, modelMarker } from './model'
import { loadExtract } from './worker'

const dot = (a: number[] = [], b: number[] = []) => a.reduce((sum, x, i) => sum + x * (b[i] ?? 0), 0)
/** Kept between runs so the 135 MB download happens once per machine. */
const DIR = join(tmpdir(), 'allemni-live-model', 'multilingual-e5-small')

describe.skipIf(!process.env['ALLEMNI_LIVE'])('real multilingual-e5-small', { timeout: 600_000 }, () => {
  it('puts a query nearer the passage that answers it', async () => {
    if (!existsSync(join(DIR, modelMarker(MODEL)))) {
      const result = await downloadModel({ dir: DIR, model: MODEL, fetch, onProgress: () => {}, signal: new AbortController().signal })
      expect(result).toBe('ok')
    }
    const extract = await loadExtract(DIR)
    const [query] = await extract(withPrefix(['kahve'], 'query'))
    const [coffee, bus] = await extract(withPrefix(['Bir kahve lütfen', 'Otobüs geç geldi'], 'passage'))
    expect(query).toHaveLength(MODEL.dimensions)
    expect(dot(query, coffee)).toBeGreaterThan(dot(query, bus))
  })
})
