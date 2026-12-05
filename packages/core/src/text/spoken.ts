import { normalizeTr } from './normalize'

/** Scores a shadowing attempt: which expected words were heard, in order. */
export function compareSpoken(
  expected: string,
  heard: string,
): { score: number; words: { text: string; ok: boolean }[] } {
  const want = expected
    .trim()
    .split(/\s+/u)
    .flatMap((raw) => {
      const keys = normalizeTr(raw).split(' ').filter(Boolean)
      return keys.length === 1 ? keys.map((key) => ({ text: raw, key })) : keys.map((key) => ({ text: key, key }))
    })
  if (want.length === 0) return { score: 0, words: [] }
  const got = normalizeTr(heard).split(' ').filter(Boolean)

  // lcs(i, j) = longest in-order match of want[i..] against got[j..]
  const cols = got.length + 1
  const table = new Array<number>((want.length + 1) * cols).fill(0)
  const lcs = (i: number, j: number) => table[i * cols + j] ?? 0
  const match = (i: number, j: number) => sameWord(want[i]?.key ?? '', got[j] ?? '')
  for (let i = want.length - 1; i >= 0; i--) {
    for (let j = got.length - 1; j >= 0; j--) {
      table[i * cols + j] = match(i, j) ? lcs(i + 1, j + 1) + 1 : Math.max(lcs(i + 1, j), lcs(i, j + 1))
    }
  }

  const ok = new Set<number>()
  for (let i = 0, j = 0; i < want.length && j < got.length; ) {
    if (match(i, j) && lcs(i, j) === lcs(i + 1, j + 1) + 1) {
      ok.add(i++)
      j++
    } else if (lcs(i + 1, j) >= lcs(i, j + 1)) i++
    else j++
  }

  return {
    score: ok.size / want.length,
    words: want.map((w, i) => ({ text: w.text, ok: ok.has(i) })),
  }
}

function sameWord(want: string, got: string): boolean {
  if (want === got) return true
  return [...want].length >= 5 && editDistance(want, got) <= 1
}

function editDistance(a: string, b: string): number {
  const x = [...a]
  const y = [...b]
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j)
  x.forEach((cx, i) => {
    const row = [i + 1]
    y.forEach((cy, j) => {
      row.push(Math.min((prev[j + 1] ?? 0) + 1, (row[j] ?? 0) + 1, (prev[j] ?? 0) + (cx === cy ? 0 : 1)))
    })
    prev = row
  })
  return prev[y.length] ?? 0
}
