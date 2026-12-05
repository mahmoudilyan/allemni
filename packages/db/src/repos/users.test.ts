import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { closeDb, openDb } from '../client'
import { createUser, getFirstUser, updateUser } from './users'

const MIGRATIONS = fileURLToPath(new URL('../../migrations', import.meta.url))

const mahmoud = { displayName: 'Mahmoud', uiLocale: 'ar', explanationLocale: 'ar', timeZone: 'Europe/Istanbul' }

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('users repo', { timeout: 30_000 }, () => {
  it('createUser + getFirstUser round-trips with desiredRetention 0.9', async () => {
    const db = await openDb({})
    expect(await getFirstUser(db)).toBeNull()

    const created = await createUser(db, mahmoud)
    await createUser(db, { ...mahmoud, displayName: 'Second' })

    expect(created).toMatchObject({ ...mahmoud, desiredRetention: 0.9, aiMode: 'none', dailyBudgetUsd: 1 })
    expect(await getFirstUser(db)).toEqual(created)
  })

  it('updateUser changes only given fields', async () => {
    const db = await openDb({})
    const created = await createUser(db, mahmoud)

    const updated = await updateUser(db, created.id, { uiLocale: 'en', desiredRetention: 0.85 })

    expect(updated).toEqual({ ...created, uiLocale: 'en', desiredRetention: 0.85 })
    expect(await getFirstUser(db)).toEqual(updated)
  })

  it('updateUser sets AI mode and daily budget', async () => {
    const db = await openDb({})
    const created = await createUser(db, mahmoud)

    expect(await updateUser(db, created.id, { aiMode: 'api_key', dailyBudgetUsd: 2.5 }))
      .toEqual({ ...created, aiMode: 'api_key', dailyBudgetUsd: 2.5 })
  })
})

describe('users voice providers', { timeout: 30_000 }, () => {
  it('a new learner speaks with the Mac voice and listens with whisper', async () => {
    const db = await openDb({})
    expect(await createUser(db, mahmoud)).toMatchObject({ ttsProvider: 'mac', ttsVoiceId: null, sttProvider: 'whisper' })
  })

  it('updateUser stores the chosen providers and voice', async () => {
    const db = await openDb({})
    const created = await createUser(db, mahmoud)
    const patch = { ttsProvider: 'elevenlabs', ttsVoiceId: 'EXAVITQu4vr4xnSDxMaL', sttProvider: 'elevenlabs' } as const
    expect(await updateUser(db, created.id, patch)).toEqual({ ...created, ...patch })
  })
})

describe('users Google voice', { timeout: 60_000 }, () => {
  it('a new learner has no Google voice; updateUser stores one with the google provider', async () => {
    const db = await openDb({})
    const created = await createUser(db, mahmoud)
    expect(created).toMatchObject({ ttsProvider: 'mac', googleVoice: null })
    const patch = { ttsProvider: 'google', googleVoice: 'tr-TR-Wavenet-B' } as const
    expect(await updateUser(db, created.id, patch)).toEqual({ ...created, ...patch })
  })

  it('0012 applies on a database made by 0011: an existing learner keeps their provider and gets no Google voice', async () => {
    const root = await mkdtemp(join(tmpdir(), 'allemni-db-0012-'))
    try {
      const upTo11 = join(root, 'migrations')
      await cp(MIGRATIONS, upTo11, { recursive: true })
      const journalPath = join(upTo11, 'meta', '_journal.json')
      const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: { idx: number; tag: string }[] }
      expect(journal.entries.some((e) => e.tag === '0012_google_voice')).toBe(true)
      journal.entries = journal.entries.filter((e) => e.idx <= 11)
      await writeFile(journalPath, JSON.stringify(journal))

      const dataDir = join(root, 'pg')
      const old = await openDb({ dataDir, migrationsFolder: upTo11 })
      await old.execute(sql`insert into users (display_name, ui_locale, explanation_locale, time_zone, tts_provider, tts_voice_id)
        values ('Mahmoud', 'ar', 'ar', 'Europe/Istanbul', 'elevenlabs', 'ayse')`)
      await closeDb(old)

      const db = await openDb({ dataDir, migrationsFolder: MIGRATIONS })
      expect(await getFirstUser(db)).toMatchObject({ ttsProvider: 'elevenlabs', ttsVoiceId: 'ayse', googleVoice: null })
      await closeDb(db)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('a new learner has no week start (it follows the language); updateUser stores one and clears it', async () => {
    const db = await openDb({})
    const created = await createUser(db, mahmoud)
    expect(created.weekStart).toBeNull()
    expect(await updateUser(db, created.id, { weekStart: 'sun' })).toEqual({ ...created, weekStart: 'sun' })
    expect(await updateUser(db, created.id, { weekStart: null })).toEqual({ ...created, weekStart: null })
  })
})

describe('users AI mode migration', { timeout: 60_000 }, () => {
  it('0017 moves a learner on the old Claude login to their own Claude Code and leaves the others alone', async () => {
    const root = await mkdtemp(join(tmpdir(), 'allemni-db-0017-'))
    try {
      const upTo16 = join(root, 'migrations')
      await cp(MIGRATIONS, upTo16, { recursive: true })
      const journalPath = join(upTo16, 'meta', '_journal.json')
      const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: { idx: number; tag: string }[] }
      expect(journal.entries.some((e) => e.tag === '0017_claude_code_mode')).toBe(true)
      journal.entries = journal.entries.filter((e) => e.idx <= 16)
      await writeFile(journalPath, JSON.stringify(journal))

      const dataDir = join(root, 'pg')
      const old = await openDb({ dataDir, migrationsFolder: upTo16 })
      await old.execute(sql`insert into users (display_name, ui_locale, explanation_locale, time_zone, ai_mode)
        values ('Mahmoud', 'ar', 'ar', 'Europe/Istanbul', 'claude_login'), ('Second', 'en', 'en', 'UTC', 'api_key')`)
      await closeDb(old)

      const db = await openDb({ dataDir, migrationsFolder: MIGRATIONS })
      const rows = await db.execute<{ display_name: string; ai_mode: string }>(sql`select display_name, ai_mode from users order by display_name`)
      expect(rows.rows).toEqual([
        { display_name: 'Mahmoud', ai_mode: 'claude_code' },
        { display_name: 'Second', ai_mode: 'api_key' },
      ])
      await closeDb(db)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
