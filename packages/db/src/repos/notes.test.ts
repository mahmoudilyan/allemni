import { describe, expect, it } from 'vitest'
import { openDb } from '../client'
import { addNote, archiveNote, listNotes, updateNote } from './notes'

const USER = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const at = (minute: number) => new Date(Date.UTC(2026, 10, 11, 10, minute))

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('notes repo', { timeout: 30_000 }, () => {
  it('addNote round-trips; listNotes is newest first and filters by status', async () => {
    const db = await openDb({})
    const first = await addNote(db, { userId: USER, text: 'Mixes up -de and -te', source: 'talk', now: at(0) })
    const second = await addNote(db, { userId: USER, text: 'Prefers short drills', source: 'user', now: at(1) })

    expect(first).toMatchObject({ userId: USER, text: 'Mixes up -de and -te', status: 'active', source: 'talk', createdAt: at(0) })
    expect((await listNotes(db, USER)).map((n) => n.id)).toEqual([second.id, first.id])

    await archiveNote(db, USER, first.id)
    expect((await listNotes(db, USER, 'active')).map((n) => n.id)).toEqual([second.id])
    expect((await listNotes(db, USER, 'archived')).map((n) => n.id)).toEqual([first.id])
  })

  it('updateNote changes the text', async () => {
    const db = await openDb({})
    const note = await addNote(db, { userId: USER, text: 'old', source: 'talk', now: at(0) })
    expect(await updateNote(db, USER, note.id, 'new')).toMatchObject({ id: note.id, text: 'new' })
    expect((await listNotes(db, USER))[0]?.text).toBe('new')
  })

  it("another user's id can't read, update or archive a note", async () => {
    const db = await openDb({})
    const note = await addNote(db, { userId: USER, text: 'mine', source: 'talk', now: at(0) })

    expect(await listNotes(db, OTHER)).toEqual([])
    expect(await updateNote(db, OTHER, note.id, 'hijacked')).toBeNull()
    expect(await archiveNote(db, OTHER, note.id)).toBeNull()
    expect(await listNotes(db, USER, 'active')).toMatchObject([{ id: note.id, text: 'mine' }])
  })

  it('caps active notes at 30 by archiving the oldest', async () => {
    const db = await openDb({})
    const ids: string[] = []
    for (let i = 0; i < 31; i++) ids.push((await addNote(db, { userId: USER, text: `n${i}`, source: 'talk', now: at(i) })).id)
    await addNote(db, { userId: OTHER, text: 'theirs', source: 'talk', now: at(0) })

    const active = await listNotes(db, USER, 'active')
    expect(active).toHaveLength(30)
    expect(active.map((n) => n.id)).not.toContain(ids[0])
    expect((await listNotes(db, USER, 'archived')).map((n) => n.id)).toEqual([ids[0]])
    expect(await listNotes(db, OTHER, 'active')).toHaveLength(1)
  })
})
