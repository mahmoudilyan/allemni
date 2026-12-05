import type { LearnText } from '../graph/schema'
import { seededRandom } from './interleave'

/**
 * A new topic's two quick checks, built from its own words with no AI: a guess before the explanation
 * (pretesting: an attempt, even a wrong one, makes the explanation that follows stick better) and a
 * recall at the end. Indices point into `entries`; `options[answer] === prompt`.
 */
export interface QuickCheck {
  prompt: number
  options: number[]
  answer: number
}

export interface QuickChecks {
  entries: LearnText[]
  guess: QuickCheck
  recall: QuickCheck
}

const MAX_OPTIONS = 3

/** Indices of the entries whose target and gloss are both unique, so every option can be told apart. */
function usable(texts: LearnText[]): number[] {
  const glossKey = (t: LearnText) => JSON.stringify(Object.entries(t.gloss).sort())
  const count = (key: (t: LearnText) => string) => {
    const seen = new Map<string, number>()
    for (const t of texts) seen.set(key(t), (seen.get(key(t)) ?? 0) + 1)
    return seen
  }
  const targets = count((t) => t.target.trim())
  const glosses = count(glossKey)
  return texts.flatMap((t, i) => (t.target.trim() !== '' && targets.get(t.target.trim()) === 1 && glosses.get(glossKey(t)) === 1 ? [i] : []))
}

/** The topic's items, else its examples. Null when neither has two entries to tell apart: the step then reads as before. */
export function quickChecks(node: { items: LearnText[]; examples: LearnText[] }, seed: string): QuickChecks | null {
  const entries = usable(node.items).length >= 2 ? node.items : usable(node.examples).length >= 2 ? node.examples : null
  if (!entries) return null
  const pool = usable(entries)
  const random = seededRandom(seed)
  const [first, second] = shuffle(pool, random)
  if (first === undefined || second === undefined) return null
  const make = (prompt: number): QuickCheck => {
    const others = shuffle(pool.filter((i) => i !== prompt), random).slice(0, MAX_OPTIONS - 1)
    const options = shuffle([prompt, ...others], random)
    return { prompt, options, answer: options.indexOf(prompt) }
  }
  return { entries, guess: make(first), recall: make(second) }
}

function shuffle<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const a = out[i]
    const b = out[j]
    if (a === undefined || b === undefined) continue
    out[i] = b
    out[j] = a
  }
  return out
}
