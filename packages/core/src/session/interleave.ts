import { answersMatch } from '../text/normalize'

/**
 * Interleaving and production practice for the review step.
 *
 * Interleaved practice (topics mixed rather than blocked) makes each card a small "which one is this?"
 * decision, and retrieving the target-language form (production) is harder, and better remembered,
 * than recognising it. Both are deterministic for a seed, so a session and its tests are stable.
 */

/** A small seeded generator (FNV-1a hash of the seed into mulberry32); returns numbers in [0, 1). */
export function seededRandom(seed: string): () => number {
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  let state = h >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Mixes items across topics, each topic keeping its own order (the order the topics arrive in does not matter). The next topic is drawn at random
 * (weighted by what it has left) from those other than the last one, except when one topic holds more
 * than half of what is left: it goes now, or it could not be spread out later. So no topic comes twice
 * in a row unless the counts make that unavoidable.
 */
export function interleaveByTopic<T>(items: readonly T[], topicOf: (item: T) => string, seed: string): T[] {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const topic = topicOf(item)
    const group = groups.get(topic)
    if (group) group.push(item)
    else groups.set(topic, [item])
  }
  const random = seededRandom(seed)
  // Topics in a fixed order, so the result depends on the seed and the items, not on how ties arrived.
  const queues = [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([topic, list]) => ({ topic, list, next: 0 }))
  const out: T[] = []
  let last: string | null = null
  while (out.length < items.length) {
    const open = queues.filter((q) => q.next < q.list.length)
    const left = (q: (typeof open)[number]) => q.list.length - q.next
    const total = open.reduce((sum, q) => sum + left(q), 0)
    const others = open.filter((q) => q.topic !== last)
    const candidates = others.length > 0 ? others : open
    const forced = candidates.find((q) => left(q) * 2 > total)
    let pick = forced
    if (!pick) {
      let roll = random() * candidates.reduce((sum, q) => sum + left(q), 0)
      pick = candidates.find((q) => (roll -= left(q)) < 0) ?? candidates[candidates.length - 1]
    }
    if (!pick) break
    const item = pick.list[pick.next++]
    if (item !== undefined) out.push(item)
    last = pick.topic
  }
  return out
}

export type ReviewMode = 'recall' | 'produce'

/** About half of the eligible cards are asked the other way round. */
export const PRODUCE_SHARE = 0.5

const MAX_PRODUCE_WORDS = 3
const MAX_PRODUCE_LENGTH = 40
const NOT_TYPABLE = /[→←=<>…]/u

/** The forms a target accepts: `ılık / ilik` is either, and a gloss in brackets is not typed. */
function alternatives(target: string): string[] {
  return target
    .split('/')
    .map((s) => s.replace(/\([^)]*\)/gu, '').trim())
    .filter((s) => s.length > 0)
}

/** A target short and plain enough to type from memory: a word or a short phrase, not a sentence, a rule or a suffix. */
export function canProduce(target: string): boolean {
  if (NOT_TYPABLE.test(target) || target.length > MAX_PRODUCE_LENGTH) return false
  const forms = alternatives(target)
  return forms.length > 0 && forms.every((f) => !f.startsWith('-') && f.split(/\s+/u).length <= MAX_PRODUCE_WORDS)
}

/**
 * Production practice only once a card has been recalled successfully at least once (FSRS state
 * `review`): new and lapsed cards are still being learned, so they are recognised first.
 */
export function reviewMode(card: { state: 'new' | 'learning' | 'review' | 'relearning'; target: string }, random: () => number): ReviewMode {
  if (card.state !== 'review' || !canProduce(card.target)) return 'recall'
  return random() < PRODUCE_SHARE ? 'produce' : 'recall'
}

/** Whether a typed or spoken answer is one of the target's forms. */
export function productionMatches(given: string, target: string, language: string): boolean {
  if (given.trim() === '') return false
  return alternatives(target).some((form) => answersMatch(given, form, language))
}
