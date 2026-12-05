#!/usr/bin/env node
// pnpm shots [--only=today,roadmap] [--no-build]: screenshots of the app beside the approved prototype.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import process from 'node:process'
import { URL, fileURLToPath, pathToFileURL } from 'node:url'

/** The six steps of Make a Guru: Who, Calling, Craft, Sources, Voice, Meet. */
export const MAKE_GURU = ['make-guru-1', 'make-guru-2', 'make-guru-3', 'make-guru-4', 'make-guru-5', 'make-guru-6']
/** The New plan window (Plan 20): Type, What (a language; a topic), About you, Goal, then Draft while writing and ready. */
export const NEW_PLAN = ['new-plan-1', 'new-plan-2', 'new-plan-topic', 'new-plan-about', 'new-plan-3', 'new-plan-draft-writing', 'new-plan-draft']
export const SCREENS = [
  'welcome', ...NEW_PLAN,
  'today', 'today-none', 'today-draft', 'learning', 'roadmap', 'plan-ladder', 'roadmap-media', 'lesson', 'review', 'practice', 'talk-step', 'task', 'done',
  'talk', 'talk-handsfree', 'watch', 'gurus', 'guru', 'guru-knows', ...MAKE_GURU, 'library', 'progress', 'weekly', 'settings', 'settings-voice', 'settings-voice-google', 'settings-phone', 'pair',
]
/** The screens docs/design/prototype-a.html has. */
export const REF_SCREENS = ['learning', 'roadmap', 'lesson', 'library', 'talk']
/** The screens shot from docs/design/prototype-c.html; for a screen in both lists, prototype C is the reference. */
export const REF_C_SCREENS = ['today', 'gurus', 'guru', 'guru-knows', ...MAKE_GURU, 'roadmap', 'plan-ladder', ...NEW_PLAN.filter((s) => s !== 'new-plan-about')]

/** Which prototype a screen's reference comes from, if any. */
export function refPrototype(screen) {
  if (REF_C_SCREENS.includes(screen)) return 'c'
  if (REF_SCREENS.includes(screen)) return 'a'
  return null
}
export const LOCALES = ['en', 'ar']
export const VIEWPORTS = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } }

const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const SHOTS_DIR = join(ROOT, 'artifacts/shots')
/** One JSON line per shot the run could not take: { screen, locale, viewport, reason }. */
export const SKIPPED_FILE = join(SHOTS_DIR, 'skipped.jsonl')

export function shotFile(screen, locale, viewport) {
  return `${screen}.${locale}.${viewport}.png`
}

export function parseArgs(argv) {
  let only = null
  let build = true
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--no-build') build = false
    else if (arg === '--only') only = argv[++i] ?? ''
    else if (arg.startsWith('--only=')) only = arg.slice('--only='.length)
    else throw new Error(`Unknown argument: ${arg}`)
  }
  if (only === null) return { screens: SCREENS, build }
  const named = only.split(',').map((s) => s.trim()).filter(Boolean)
  const unknown = named.filter((s) => !SCREENS.includes(s))
  if (unknown.length > 0) throw new Error(`Unknown screen: ${unknown.join(', ')}. Screens: ${SCREENS.join(', ')}`)
  return { screens: SCREENS.filter((s) => named.includes(s)), build }
}

const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** `files` are paths relative to the shots dir; a shot that is neither there nor skipped shows as missing. */
export function contactSheet({ screens, files, skipped }) {
  const reasons = new Map(skipped.map((s) => [shotFile(s.screen, s.locale, s.viewport), s.reason]))
  const cell = (file, fallback) =>
    files.has(file) ? `<td><a href="${file}"><img src="${file}" alt="" loading="lazy"></a></td>` : `<td class="none">${escape(fallback)}</td>`
  const rows = screens.flatMap((screen) =>
    LOCALES.flatMap((locale) =>
      Object.keys(VIEWPORTS).map((viewport) => {
        const file = shotFile(screen, locale, viewport)
        const ref = refPrototype(screen) ? cell(`ref/${file}`, 'Reference not captured') : '<td class="none">No prototype screen</td>'
        return `<tr data-shot="${file}"><th>${screen}<br><small>${locale} · ${viewport}</small></th>${cell(file, reasons.get(file) ?? 'Not captured')}${ref}</tr>`
      }),
    ),
  )
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Allemni shots</title>
<style>
body { margin: 16px; font: 14px/1.4 system-ui, sans-serif; background: #fff; color: #222; }
table { border-collapse: collapse; width: 100%; }
th, td { border-block-end: 1px solid #ddd; padding: 8px; vertical-align: top; text-align: start; }
th { width: 10rem; font-weight: 600; }
img { max-width: 100%; max-height: 520px; border: 1px solid #ddd; }
.none { color: #888; font-style: italic; }
</style></head>
<body><h1>Allemni shots</h1>
<table><thead><tr><th>Screen</th><th>App</th><th>Prototype</th></tr></thead><tbody>
${rows.join('\n')}
</tbody></table></body></html>
`
}

function listFiles(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.png'))
}

function readSkipped() {
  if (!existsSync(SKIPPED_FILE)) return []
  return readFileSync(SKIPPED_FILE, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
}

function main() {
  const { screens, build } = parseArgs(process.argv.slice(2))
  mkdirSync(SHOTS_DIR, { recursive: true })
  // A screen that is skipped this run must not keep last run's picture.
  for (const file of listFiles(SHOTS_DIR)) {
    if (screens.some((s) => file.replace(/^ref\//, '').startsWith(`${s}.`))) rmSync(join(SHOTS_DIR, file))
  }
  rmSync(SKIPPED_FILE, { force: true })
  const pnpm = (args, env = {}) => execFileSync('pnpm', args, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } })
  if (build) pnpm(['--filter', '@allemni/desktop', 'build'])
  let failed = false
  try {
    pnpm(['--filter', '@allemni/desktop', 'exec', 'playwright', 'test', '-c', 'playwright.shots.config.ts'], {
      ALLEMNI_SHOTS: '1',
      SHOTS_ONLY: screens.join(','),
    })
  } catch {
    failed = true
  }
  const files = new Set(listFiles(SHOTS_DIR))
  const skipped = readSkipped()
  writeFileSync(join(SHOTS_DIR, 'index.html'), contactSheet({ screens, files, skipped }))
  const taken = [...files].filter((f) => !f.startsWith('ref/') && screens.some((s) => f.startsWith(`${s}.`))).length
  process.stdout.write(`\n${taken} app shots, ${skipped.length} skipped. Contact sheet: ${relative(process.cwd(), join(SHOTS_DIR, 'index.html'))}\n`)
  for (const s of skipped) process.stdout.write(`  skipped ${shotFile(s.screen, s.locale, s.viewport)}: ${s.reason}\n`)
  if (failed) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
