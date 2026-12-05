import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test, vi } from 'vitest'
import { runCheck } from './check-locales'

type Fixture = Record<string, Record<string, unknown>>

function fixtureDir(locales: Record<string, Fixture>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'locales-'))
  for (const [locale, namespaces] of Object.entries(locales)) {
    mkdirSync(path.join(dir, locale))
    for (const [ns, messages] of Object.entries(namespaces)) {
      writeFileSync(path.join(dir, locale, `${ns}.json`), JSON.stringify(messages))
    }
  }
  return dir
}

function run(locales: Record<string, Fixture>) {
  const log = vi.fn<(line: string) => void>()
  const code = runCheck(fixtureDir(locales), Object.keys(locales), log)
  return { code, lines: log.mock.calls.map(([line]) => line) }
}

test('passes on matching fixtures', () => {
  const { code, lines } = run({
    en: { common: { nav: { home: 'Home' }, minutes: '{count, plural, one {# minute} other {# minutes}}' } },
    ar: { common: { nav: { home: 'الرئيسية' }, minutes: '{count, plural, one {دقيقة} other {# دقيقة}}' } },
  })
  expect(lines).toEqual([])
  expect(code).toBe(0)
})

test('fails on missing key', () => {
  const { code, lines } = run({
    en: { common: { nav: { home: 'Home', roadmap: 'Roadmap' } } },
    ar: { common: { nav: { home: 'الرئيسية' } } },
  })
  expect(code).toBe(1)
  expect(lines).toContain('ar/common.json: missing key nav.roadmap')
})

test('fails on missing namespace file', () => {
  const { code, lines } = run({
    en: { common: { a: 'A' }, home: { b: 'B' } },
    ar: { common: { a: 'أ' } },
  })
  expect(code).toBe(1)
  expect(lines).toContain('ar/home.json: missing file')
})

test('fails on argument mismatch', () => {
  const { code, lines } = run({
    en: { common: { minutes: '{count} minutes' } },
    ar: { common: { minutes: '{n} دقيقة' } },
  })
  expect(code).toBe(1)
  expect(lines.some((l) => l.startsWith('ar/common.json: arguments differ for minutes'))).toBe(true)
})

test('fails on unparsable ICU', () => {
  const { code, lines } = run({
    en: { common: { a: '{count, plural, one {x}' } },
    ar: { common: { a: 'ok' } },
  })
  expect(code).toBe(1)
  expect(lines.some((l) => l.startsWith('en/common.json: invalid ICU in a'))).toBe(true)
})

test('fails on empty value', () => {
  const { code, lines } = run({
    en: { common: { a: 'A' } },
    ar: { common: { a: '  ' } },
  })
  expect(code).toBe(1)
  expect(lines).toContain('ar/common.json: empty value a')
})
