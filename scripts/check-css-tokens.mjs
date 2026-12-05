import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import process from 'node:process'

const DEFAULT_ROOTS = ['packages/ui/src', 'apps/desktop/src/renderer']
const TOKENS_FILE = join('styles', 'tokens.css')

const CHECKS = [
  { pattern: /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|oklch)\(|\d+px\b/i, message: 'raw design value; use a token from tokens.css' },
  {
    pattern: /\b(margin|padding|border)-(left|right)\b|text-align:\s*(left|right)\b|(^|\s|;|\{)(left|right)\s*:/,
    message: 'physical direction; use a logical property (inline-start/inline-end)',
  },
]

function cssFiles(dir) {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  return entries.flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : cssFiles(path)
    return entry.name.endsWith('.css') ? [path] : []
  })
}

const roots = process.argv.length > 2 ? process.argv.slice(2) : DEFAULT_ROOTS
const hits = roots.flatMap((root) =>
  cssFiles(root)
    .filter((file) => relative(root, file) !== TOKENS_FILE)
    .flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          CHECKS.filter(({ pattern }) => pattern.test(line)).map(({ message }) => `${file}:${index + 1}: ${message}`),
        ),
    ),
)

for (const hit of hits) process.stdout.write(`${hit}\n`)
process.exitCode = hits.length > 0 ? 1 : 0
