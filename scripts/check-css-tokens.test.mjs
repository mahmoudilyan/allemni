import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { URL, fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./check-css-tokens.mjs', import.meta.url))
const offending = 'a {\n  color:#fff;\n  margin-left:0;\n}\n'

function run(root) {
  try {
    return { code: 0, out: execFileSync('node', [script, root], { encoding: 'utf8' }) }
  } catch (error) {
    return { code: error.status, out: String(error.stdout) }
  }
}

test('flags raw colors and physical properties outside tokens.css', () => {
  const root = mkdtempSync(join(tmpdir(), 'css-tokens-'))
  writeFileSync(join(root, 'a.css'), offending)
  const { code, out } = run(root)
  assert.equal(code, 1)
  const hits = out.trim().split('\n')
  assert.equal(hits.length, 2)
  assert.match(hits[0], /a\.css:2: /)
  assert.match(hits[1], /a\.css:3: /)
})

test('allows raw values in styles/tokens.css', () => {
  const root = mkdtempSync(join(tmpdir(), 'css-tokens-'))
  mkdirSync(join(root, 'styles'))
  writeFileSync(join(root, 'styles', 'tokens.css'), offending)
  assert.equal(run(root).code, 0)
})
