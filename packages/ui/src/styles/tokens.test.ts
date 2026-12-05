import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

// The design tokens of docs/design/prototype-a.html, by their prototype names.
const TOKENS = [
  'bg',
  'side',
  'fg',
  'muted',
  'faint',
  'hover',
  'press',
  'border',
  'input',
  'card',
  'sunken',
  'accent',
  'accent-soft',
  'accent-ink',
  'ok',
  'ok-soft',
  'warn',
  'warn-soft',
  'tile-a',
  'tile-b',
  'tile-c',
  'tile-d',
  'tile-a-ink',
  'tile-b-ink',
  'tile-c-ink',
  'tile-d-ink',
  'shadow-sm',
  'shadow-md',
  'scrim',
  'r-sm',
  'r-md',
  'r-lg',
  'ease',
] as const
type Token = (typeof TOKENS)[number]

const FIXED: Token[] = ['r-sm', 'r-md', 'r-lg', 'ease']
const THEMED = TOKENS.filter((token) => !FIXED.includes(token))
const COLORS = THEMED.filter((token) => !['shadow-sm', 'shadow-md', 'scrim'].includes(token))

const css = readFileSync(join(import.meta.dirname, 'tokens.css'), 'utf8')

function block(selector: RegExp): string {
  const match = selector.exec(css)
  if (!match) throw new Error(`no block for ${selector}`)
  const start = match.index + match[0].length
  return css.slice(start, css.indexOf('}', start))
}

const light = block(/(?:^|\n):root\s*\{/)
const dark = block(/prefers-color-scheme:\s*dark\)\s*\{\s*:root\s*\{/)

function declarations(body: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const match of body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) {
    const [, name, value] = match
    if (name && value) out.set(name, value.trim())
  }
  return out
}

type Rgba = [number, number, number, number]

function parseColor(value: string): Rgba {
  const hex = /^#([0-9a-f]{6})$/i.exec(value)?.[1]
  if (hex) return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16), 1]
  const rgb = /^rgb\((\d+) (\d+) (\d+)(?: \/ ([\d.]+))?\)$/.exec(value)
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])]
  throw new Error(`unparsed color "${value}"`)
}

function over(top: Rgba, base: Rgba): Rgba {
  const a = top[3]
  return [top[0] * a + base[0] * (1 - a), top[1] * a + base[1] * (1 - a), top[2] * a + base[2] * (1 - a), 1]
}

function luminance([r, g, b]: Rgba): number {
  const [lr, lg, lb] = [r, g, b].map((c) => {
    const s = c / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
}

function contrast(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

// [text, background, background layered on, minimum]. Text that carries meaning reaches 4.5:1 where it sits.
const PAIRS: [Token, Token, Token | null, number][] = [
  ['fg', 'bg', null, 4.5],
  ['fg', 'side', null, 4.5],
  ['fg', 'press', 'side', 4.5],
  ['muted', 'bg', null, 4.5],
  ['muted', 'side', null, 4.5],
  ['muted', 'sunken', null, 4.5],
  ['muted', 'hover', 'side', 4.5],
  ['muted', 'press', 'side', 4.5],
  ['accent', 'bg', null, 4.5],
  ['accent', 'accent-soft', 'bg', 4.5],
  ['accent-ink', 'accent', null, 4.5],
  ['ok', 'ok-soft', 'bg', 4.5],
  ['warn', 'warn-soft', 'bg', 4.5],
  ['warn', 'sunken', null, 4.5],
  // Tiles carry letters too (a plan's "TR"), not only icons.
  ['tile-a-ink', 'tile-a', null, 4.5],
  ['tile-b-ink', 'tile-b', null, 4.5],
  ['tile-c-ink', 'tile-c', null, 4.5],
  ['tile-d-ink', 'tile-d', null, 4.5],
]

test('dark tokens follow the system preference', () => {
  expect(css).toMatch(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{/)
})

test.each(FIXED)('--%s is defined once for both themes', (token) => {
  expect(declarations(light).get(token)).toBeTruthy()
})

describe.each([
  ['light', declarations(light)],
  ['dark', declarations(dark)],
])('%s theme', (_theme, tokens) => {
  test.each(THEMED)('defines --%s', (token) => {
    expect(tokens.get(token)).toBeTruthy()
  })

  test.each(COLORS)('--%s is a hex or rgb() color', (token) => {
    expect(() => parseColor(tokens.get(token) ?? '')).not.toThrow()
  })

  test.each(PAIRS)('%s on %s (over %s) reaches %s:1', (fg, bg, base, min) => {
    const color = (token: Token) => parseColor(tokens.get(token) ?? '')
    const surface = base ? over(color(bg), color(base)) : color(bg)
    expect(contrast(over(color(fg), surface), surface)).toBeGreaterThanOrEqual(min)
  })
})

test.each(COLORS)('Tailwind reads --%s as a color utility', (token) => {
  expect(css).toContain(`--color-${token}: var(--${token});`)
})
