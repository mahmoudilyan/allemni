import { describe, expect, it } from 'vitest'
import { openDb } from '../client'
import { getDocs, putDoc } from './memory-docs'

const USER = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const PLAN = '00000000-0000-4000-8000-0000000000a1'
const at = (day: number) => new Date(Date.UTC(2026, 10, day, 10))

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('memory docs repo', { timeout: 30_000 }, () => {
  it('putDoc replaces the document for its user, scope and kind', async () => {
    const db = await openDb({})
    await putDoc(db, { userId: USER, scope: PLAN, kind: 'recent', body: 'old', now: at(10) })
    await putDoc(db, { userId: USER, scope: PLAN, kind: 'recent', body: 'new', now: at(11) })
    await putDoc(db, { userId: USER, scope: PLAN, kind: 'scope', body: 'plan', now: at(11) })
    await putDoc(db, { userId: USER, scope: 'global', kind: 'preferences', body: 'slow', now: at(11) })
    await putDoc(db, { userId: OTHER, scope: PLAN, kind: 'recent', body: 'theirs', now: at(11) })

    const docs = await getDocs(db, USER, [PLAN, 'global'])
    expect(docs.map((d) => [d.scope, d.kind, d.body]).sort()).toEqual([
      [PLAN, 'recent', 'new'],
      [PLAN, 'scope', 'plan'],
      ['global', 'preferences', 'slow'],
    ].sort())
    expect(docs.find((d) => d.kind === 'recent')?.updatedAt).toEqual(at(11))
    expect(await getDocs(db, USER, ['global'])).toHaveLength(1)
    expect(await getDocs(db, USER, [])).toEqual([])
  })
})
