import type { GraphNode, LearnText } from '../graph/schema'
import type { Locale } from '../i18n/locales'
import { BLANK, checkExercise, foldSource } from './check'
import type { Exercise } from './schema'

const DEFAULT_MAX = 3
const EDGE_PUNCTUATION = /^(\P{L}*)(.*?)(\P{L}*)$/u

/**
 * The no-AI exercise set for a node: `choose` (target to gloss, distractors from the node's other
 * faces, then its siblings') interleaved with `cloze` (an example with one item word blanked).
 * Deterministic, and only exercises that pass `checkExercise` are returned.
 */
export function exercisesFromItems(node: GraphNode, siblings: GraphNode[], locale: Locale, max = DEFAULT_MAX): Exercise[] {
  return interleave(chooseExercises(node, siblings, locale), clozeExercises(node))
    .filter((ex) => checkExercise(ex, node).length === 0)
    .slice(0, max)
}

function chooseExercises(node: GraphNode, siblings: GraphNode[], locale: Locale): Exercise[] {
  const faces = facesOf(node)
  const siblingGlosses = siblings.filter((s) => s.id !== node.id).flatMap(facesOf).map((t) => glossOf(t, locale))
  return faces.flatMap((face, i): Exercise[] => {
    const answer = glossOf(face, locale)
    const ownOthers = [...faces.slice(i + 1), ...faces.slice(0, i)].map((t) => glossOf(t, locale))
    const distractors = firstDistinct([answer, ...ownOthers, ...siblingGlosses], 4).slice(1)
    if (answer === undefined || distractors.length < 3) return []
    const correct = (i % 4) as 0 | 1 | 2 | 3
    const options = [...distractors]
    options.splice(correct, 0, answer)
    return [{
      id: `${node.id}:choose:${i}`,
      nodeId: node.id,
      kind: 'choose',
      prompt: face.target,
      options: options as [string, string, string, string],
      correct,
      sourceQuote: face.target,
    }]
  })
}

function clozeExercises(node: GraphNode): Exercise[] {
  const itemWords = new Set(node.items.map((t) => foldSource(t.target)))
  return node.examples.flatMap((example, i): Exercise[] => {
    const tokens = example.target.split(' ')
    const hits = tokens.flatMap((token, at) => {
      const [, lead = '', core = '', trail = ''] = EDGE_PUNCTUATION.exec(token) ?? []
      return core !== '' && itemWords.has(foldSource(core)) ? [{ at, lead, core, trail }] : []
    })
    const [hit] = hits
    if (hit === undefined || hits.length !== 1) return []
    const { at, lead, core, trail } = hit
    const prompt = tokens.map((t, j) => (j === at ? `${lead}${BLANK}${trail}` : t)).join(' ')
    return [{
      id: `${node.id}:cloze:${i}`,
      nodeId: node.id,
      kind: 'cloze',
      prompt,
      answers: [core],
      hint: example.gloss,
      sourceQuote: example.target,
    }]
  })
}

const facesOf = (node: GraphNode): LearnText[] => [...node.items, ...node.examples]

const glossOf = (t: LearnText, locale: Locale): string | undefined => t.gloss[locale] ?? t.gloss.en

/** The first `n` texts that are defined and distinct by folded text, in order. */
function firstDistinct(texts: (string | undefined)[], n: number): string[] {
  const seen = new Map<string, string>()
  for (const t of texts) {
    if (seen.size === n) break
    if (t === undefined) continue
    const key = foldSource(t)
    if (!seen.has(key)) seen.set(key, t)
  }
  return [...seen.values()]
}

function interleave<T>(a: T[], b: T[]): T[] {
  return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i], b[i]])
    .flat()
    .filter((x): x is T => x !== undefined)
}
