import type { Graph, GraphNode, LearnText } from '../graph/schema'
import type { Locale } from '../i18n/locales'
import { buildRoadmap, type LearnerState } from '../roadmap/roadmap'
import { answersMatch } from '../text/normalize'

export type PlacementItem = {
  id: string
  nodeId: string
  level: string
  /** recognize: prompt = target, options = 4 glosses. produce: prompt = gloss, answer = target. */
  mode: 'recognize' | 'produce'
  prompt: string
  options?: string[]
  answer: string
}

export type PlacementLevelResult = { level: string; passed: boolean; passedNodeIds: string[] }

const DEFAULT_ITEMS = 6
const OPTIONS = 4
const PASS_RATIO = 5 / 6
// v0 ships one subject (Turkish); its casing rules (İ/i, I/ı) also leave English and Arabic glosses intact.
const MATCH_LANGUAGE = 'tr'

type Face = { target: string; gloss: string }

/** Deterministic placement items for one level, spread across it in roadmap order. */
export function placementItems(graph: Graph, level: string, locale: Locale, count = DEFAULT_ITEMS): PlacementItem[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  const nodes = buildRoadmap(graph, { mastered: new Set(), learning: new Set() }, { targetLevel: level })
    .flatMap((e) => {
      const node = byId.get(e.nodeId)
      return node && node.level === level ? [{ id: node.id, faces: facesOf(node, locale) }] : []
    })
    .filter((n) => n.faces.length > 0)
  if (nodes.length === 0 || count <= 0) return []

  const step = Math.ceil(nodes.length / count)
  const spread = nodes.flatMap((node, index) => (index % step === 0 ? [{ node, index }] : []))
  const picks: { nodeId: string; index: number; face: Face; round: number }[] = []
  // A level with fewer faced nodes than `count` reuses nodes through their next face.
  for (let round = 0; picks.length < count; round++) {
    const batch = spread.flatMap(({ node, index }) => {
      const face = node.faces[round]
      return face ? [{ nodeId: node.id, index, face, round }] : []
    })
    if (batch.length === 0) break
    picks.push(...batch.slice(0, count - picks.length))
  }

  return picks.map(({ nodeId, index, face, round }, i): PlacementItem => {
    const base = { id: `${level}:${nodeId}:${round}`, nodeId, level }
    if (i % 2 === 1) return { ...base, mode: 'produce', prompt: face.gloss, answer: face.target }
    const distractors = [...nodes.slice(index + 1), ...nodes.slice(0, index)]
      .flatMap((n) => n.faces.map((f) => f.gloss))
      .filter((gloss, j, all) => gloss !== face.gloss && all.indexOf(gloss) === j)
      .slice(0, OPTIONS - 1)
    return { ...base, mode: 'recognize', prompt: face.target, options: [face.gloss, ...distractors].sort(), answer: face.gloss }
  })
}

export function scorePlacementLevel(
  items: PlacementItem[],
  answers: Record<string, string>,
): { correct: number; passed: boolean; passedNodeIds: string[] } {
  const right = items.filter((item) => answersMatch(answers[item.id] ?? '', item.answer, MATCH_LANGUAGE))
  return {
    correct: right.length,
    passed: items.length > 0 && right.length >= Math.ceil(items.length * PASS_RATIO),
    passedNodeIds: [...new Set(right.map((item) => item.nodeId))],
  }
}

/**
 * Walks the tested levels in order up to the target: a passed level assumes all its nodes;
 * the first failed level assumes only the nodes answered right, and placement stops there.
 */
export function placementOutcome(
  graph: Graph,
  targetLevel: string,
  levels: PlacementLevelResult[],
): { assumed: string[]; stoppedAt: string | null } {
  const maxLevel = graph.levels.indexOf(targetLevel)
  const assumed: string[] = []
  for (const result of levels) {
    const levelIndex = graph.levels.indexOf(result.level)
    if (levelIndex < 0 || levelIndex > maxLevel) continue
    if (!result.passed) {
      assumed.push(...result.passedNodeIds)
      return { assumed, stoppedAt: result.level }
    }
    assumed.push(...graph.nodes.filter((n) => n.level === result.level).map((n) => n.id))
  }
  return { assumed, stoppedAt: null }
}

/**
 * "I know this level": nodes at or below `level` the learner has not touched. Mastered, learning
 * (any evidence or cards, as deriveLearnerState counts it) and already-assumed nodes are left alone,
 * so re-picking a level never downgrades progress.
 */
export function assumeThroughLevel(graph: Graph, level: string, state: LearnerState): string[] {
  const maxLevel = graph.levels.indexOf(level)
  if (maxLevel < 0) return []
  const through = new Set(graph.levels.slice(0, maxLevel + 1))
  return graph.nodes
    .filter((n) => through.has(n.level) && !state.mastered.has(n.id) && !state.learning.has(n.id) && !state.assumed?.has(n.id))
    .map((n) => n.id)
}

function facesOf(node: GraphNode, locale: Locale): Face[] {
  return [...node.items, ...node.examples].flatMap((text: LearnText) => {
    const gloss = text.gloss[locale] ?? text.gloss.en
    return gloss && text.target ? [{ target: text.target, gloss }] : []
  })
}
