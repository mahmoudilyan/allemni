import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse, TYPE, type MessageFormatElement } from '@formatjs/icu-messageformat-parser'
import { LOCALES } from '@allemni/core'

// locale -> namespace -> flattened key -> raw value
type Catalog = Map<string, Map<string, Map<string, unknown>>>

function flatten(value: unknown, prefix: string, out: Map<string, unknown>): Map<string, unknown> {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}.${k}` : k, out)
  } else {
    out.set(prefix, value)
  }
  return out
}

function readCatalog(dir: string, locales: readonly string[]): Catalog {
  const catalog: Catalog = new Map()
  for (const locale of locales) {
    const localeDir = path.join(dir, locale)
    const namespaces = new Map<string, Map<string, unknown>>()
    if (existsSync(localeDir)) {
      for (const file of readdirSync(localeDir).filter((f) => f.endsWith('.json'))) {
        const json: unknown = JSON.parse(readFileSync(path.join(localeDir, file), 'utf8'))
        namespaces.set(path.basename(file, '.json'), flatten(json, '', new Map()))
      }
    }
    catalog.set(locale, namespaces)
  }
  return catalog
}

function argumentNames(elements: MessageFormatElement[], out = new Set<string>()): Set<string> {
  for (const el of elements) {
    if (el.type === TYPE.literal || el.type === TYPE.pound) continue
    if (el.type === TYPE.tag) {
      argumentNames(el.children, out)
      continue
    }
    out.add(el.value)
    if (el.type === TYPE.plural || el.type === TYPE.select) {
      for (const option of Object.values(el.options)) argumentNames(option.value, out)
    }
  }
  return out
}

const show = (args: Set<string>) => [...args].sort().map((a) => `{${a}}`).join(', ') || 'none'

// Returns one line per issue. The first locale is the reference for argument names.
export function checkLocales(dir: string, locales: readonly string[]): string[] {
  const catalog = readCatalog(dir, locales)
  const allNamespaces = new Set([...catalog.values()].flatMap((nss) => [...nss.keys()]))
  const issues: string[] = []

  for (const ns of [...allNamespaces].sort()) {
    const allKeys = new Set([...catalog.values()].flatMap((nss) => [...(nss.get(ns)?.keys() ?? [])]))
    const referenceArgs = new Map<string, Set<string>>()

    for (const locale of locales) {
      const where = `${locale}/${ns}.json`
      const messages = catalog.get(locale)?.get(ns)
      if (!messages) {
        issues.push(`${where}: missing file`)
        continue
      }
      for (const key of [...allKeys].sort()) {
        if (!messages.has(key)) {
          issues.push(`${where}: missing key ${key}`)
          continue
        }
        const value = messages.get(key)
        if (typeof value !== 'string') {
          issues.push(`${where}: not a string ${key}`)
          continue
        }
        if (!value.trim()) {
          issues.push(`${where}: empty value ${key}`)
          continue
        }
        let args: Set<string>
        try {
          args = argumentNames(parse(value))
        } catch (error) {
          issues.push(`${where}: invalid ICU in ${key} (${error instanceof Error ? error.message : String(error)})`)
          continue
        }
        const expected = referenceArgs.get(key)
        if (!expected) {
          referenceArgs.set(key, args)
        } else if (show(expected) !== show(args)) {
          issues.push(`${where}: arguments differ for ${key} (${show(args)} vs ${show(expected)})`)
        }
      }
    }
  }
  return issues
}

export function runCheck(dir: string, locales: readonly string[], log: (line: string) => void): 0 | 1 {
  const issues = checkLocales(dir, locales)
  for (const issue of issues) log(issue)
  return issues.length ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'messages')
  const code = runCheck(dir, LOCALES, (line) => console.error(line))
  if (code === 0) console.log(`check:locales: ${LOCALES.join(', ')} in parity`)
  process.exit(code)
}
