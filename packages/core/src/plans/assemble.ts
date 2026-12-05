import type { Locale } from '../i18n/locales'
import type { GraphNode, KnowledgeType, LearnText, Localized, NodeSupport, NodeType } from '../graph/schema'
import { nodeIdOf, slugify } from './ids'
import type { PlanKind } from './ladder'
import type { ReferenceTopic } from './reference'

/** The node types a language rung may have, and those a topic stage may have. */
export const LANGUAGE_NODE_TYPES = [
  'grammar', 'vocab_set', 'phrase_set', 'pronunciation', 'can_do', 'listening', 'speaking', 'reading', 'writing', 'culture',
] as const satisfies readonly NodeType[]
export const TOPIC_NODE_TYPES = ['concept', 'procedure', 'fact_set', 'project', 'can_do'] as const satisfies readonly NodeType[]

export function nodeTypesFor(kind: PlanKind): readonly NodeType[] {
  return kind === 'language' ? LANGUAGE_NODE_TYPES : TOPIC_NODE_TYPES
}

export const SOURCE_KINDS = ['framework', 'syllabus', 'textbook', 'docs', 'course', 'other'] as const
export type SourceKind = (typeof SOURCE_KINDS)[number]

/** A source a plan was written from. `checked`: its URL was fetched during this run (the adapter saw it); else only named. */
export interface PlanSource {
  id: string
  title: string
  publisher: string | null
  url: string | null
  kind: SourceKind
  checked: boolean
}

/** English text, plus the same in the plan's explanation language when that is not English. */
export interface Bilingual {
  en: string
  local?: string
}

/** One topic as the model writes it. Ids, sources and support are the code's job, never the model's. */
export interface RungDraft {
  slug: string
  type: NodeType
  knowledgeType: KnowledgeType
  title: Bilingual
  description: Bilingual
  examples: { target: string; gloss: string }[]
  items: { target: string; gloss: string }[]
  /** Slugs of this rung, or ids of earlier rungs. */
  prerequisites: string[]
  canDo: string[]
  tasks: Bilingual[]
  sourceIds: string[]
  /** Turkish only: the bundled course's id for the same topic. */
  reuseId?: string
}

export type AssembleIssue =
  | { kind: 'reuse_mismatch'; slug: string; reuseId: string }
  | { kind: 'renamed'; slug: string; id: string }
  | { kind: 'unknown_prereq'; slug: string; prereq: string }
  | { kind: 'cycle'; id: string; prereq: string }
  | { kind: 'unknown_source'; slug: string; sourceId: string }
  | { kind: 'wrong_type'; slug: string; type: string }

/** Caps on every model string stored in a node (Global Constraints). */
export const TEXT_CAP = {
  title: 80, description: 600, example: 200, task: 200, canDo: 200, sourceTitle: 160, publisher: 80, url: 500, examples: 4, items: 20, canDos: 3, tasks: 2,
} as const

// Control characters and bidi overrides/isolates can hide or reorder text; whitespace runs become one space.
const UNSAFE_CHARS = /(?!\s)[\p{Cc}‪-‮⁦-⁩]/gu

/** Cleans control and bidi characters and whitespace, then caps at `max` characters with `…`. */
export function cleanCap(s: string, max: number): string {
  const chars = [...s.normalize('NFC').replace(UNSAFE_CHARS, '').replace(/\s+/gu, ' ').trim()]
  return chars.length <= max ? chars.join('') : `${chars.slice(0, max - 1).join('')}…`
}

/** An `https:` URL of at most 500 characters, or null. */
export function safeUrl(url: string | null | undefined): string | null {
  if (!url || url.length > TEXT_CAP.url) return null
  try {
    return new URL(url).protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

/** How a source reads in `GraphNode.sources`: `Title (Publisher) https://…`. */
export function sourceLine(s: PlanSource): string {
  const publisher = s.publisher ? cleanCap(s.publisher, TEXT_CAP.publisher) : ''
  const url = safeUrl(s.url)
  return `${cleanCap(s.title, TEXT_CAP.sourceTitle)}${publisher ? ` (${publisher})` : ''}${url ? ` ${url}` : ''}`
}

function localized(text: Bilingual, locale: Locale, max: number): Localized {
  const out: Localized = { en: cleanCap(text.en, max) }
  if (locale !== 'en' && text.local) out[locale] = cleanCap(text.local, max)
  return out
}

function learnText(t: { target: string; gloss: string }, audio: boolean): LearnText {
  return { target: cleanCap(t.target, TEXT_CAP.example), gloss: { en: cleanCap(t.gloss, TEXT_CAP.example) }, ...(audio ? { audio: true } : {}) }
}

function idParts(id: string): { level: string; type: string } {
  const [, level = '', type = ''] = id.split('.')
  return { level, type }
}

export interface AssembleInput {
  kind: PlanKind
  /** The language code, or the topic graph's prefix. */
  prefix: string
  level: string
  /** The plan's explanation language. */
  locale: Locale
  drafts: RungDraft[]
  /** Nodes of rungs already written (and, for a repair, the rung itself). */
  earlier: GraphNode[]
  sources: PlanSource[]
  /** Turkish only: the bundled course's core topics of this level, whose ids may be reused. */
  reference: ReferenceTopic[]
  /** Ids a new node must not take unless it reuses them (Turkish: every seed id), so it is renamed, never merged. */
  reserved?: readonly string[]
  /** Ids to keep, aligned with `drafts` (the critic's fixes keep the node's id). */
  forceIds?: (string | undefined)[]
}

/**
 * Turns model drafts into graph nodes: ids from `nodeIdOf` (repeats and reserved ids get `-2`, `-3`), Turkish
 * `reuseId`s checked against the reference, prerequisites resolved by slug or earlier id, sources mapped and
 * `support` derived, text cleaned and capped. The nodes plus `earlier` pass `validateGraph`.
 */
export function assembleRung(a: AssembleInput): { nodes: GraphNode[]; issues: AssembleIssue[] } {
  const issues: AssembleIssue[] = []
  const types = new Set<string>(nodeTypesFor(a.kind))
  const reference = new Map(a.reference.map((r) => [r.id, r]))
  const taken = new Set<string>([...a.earlier.map((n) => n.id), ...(a.reserved ?? [])])
  const assigned = new Set<string>()
  const bySlug = new Map<string, string>()
  const sources = new Map(a.sources.map((s) => [s.id, s]))
  const level = a.level.toLowerCase()

  const kept: { draft: RungDraft; id: string }[] = []
  a.drafts.forEach((d, i) => {
    if (!types.has(d.type)) {
      issues.push({ kind: 'wrong_type', slug: d.slug, type: d.type })
      return
    }
    const slug = slugify(d.slug)
    const forced = a.forceIds?.[i]
    let id: string | undefined
    if (forced !== undefined) id = forced
    else if (d.reuseId !== undefined) {
      const parts = idParts(d.reuseId)
      const ok = reference.has(d.reuseId) && parts.level === level && parts.type === d.type && !assigned.has(d.reuseId) && !a.earlier.some((n) => n.id === d.reuseId)
      if (ok) id = d.reuseId
      else issues.push({ kind: 'reuse_mismatch', slug: d.slug, reuseId: d.reuseId })
    }
    if (id === undefined) {
      const base = nodeIdOf(a.prefix, a.level, d.type, slug)
      id = base
      for (let n = 2; taken.has(id) || assigned.has(id); n++) id = `${base}-${n}`
      if (id !== base) issues.push({ kind: 'renamed', slug: d.slug, id })
    }
    assigned.add(id)
    if (!bySlug.has(d.slug)) bySlug.set(d.slug, id)
    if (!bySlug.has(slug)) bySlug.set(slug, id)
    kept.push({ draft: d, id })
  })

  const earlierIds = new Set(a.earlier.map((n) => n.id))
  const audio = a.kind === 'language'
  const nodes = kept.map(({ draft: d, id }): GraphNode => {
    const prerequisites: string[] = []
    for (const p of d.prerequisites) {
      const target = bySlug.get(p) ?? (assigned.has(p) || earlierIds.has(p) ? p : undefined)
      if (target === undefined) issues.push({ kind: 'unknown_prereq', slug: d.slug, prereq: p })
      else if (target !== id && !prerequisites.includes(target)) prerequisites.push(target)
    }
    const cited: PlanSource[] = []
    for (const sid of d.sourceIds) {
      const s = sources.get(sid)
      if (!s) issues.push({ kind: 'unknown_source', slug: d.slug, sourceId: sid })
      else if (!cited.includes(s)) cited.push(s)
    }
    const support: NodeSupport = cited.some((s) => s.checked) ? 'checked' : cited.length > 0 ? 'cited' : 'none'
    return {
      id,
      level: a.level,
      type: d.type,
      knowledgeType: d.knowledgeType,
      title: localized(d.title, a.locale, TEXT_CAP.title),
      description: localized(d.description, a.locale, TEXT_CAP.description),
      examples: d.examples.slice(0, TEXT_CAP.examples).map((t) => learnText(t, audio)),
      items: d.items.slice(0, TEXT_CAP.items).map((t) => learnText(t, audio)),
      prerequisites,
      canDoRefs: d.canDo.slice(0, TEXT_CAP.canDos).map((c) => cleanCap(c, TEXT_CAP.canDo)),
      tasks: d.tasks.slice(0, TEXT_CAP.tasks).map((t) => localized(t, a.locale, TEXT_CAP.task)),
      sources: cited.map(sourceLine),
      verified: false,
      support,
    }
  })
  const pruned = pruneEdges(nodes, a.earlier)
  return { nodes: pruned.nodes, issues: [...issues, ...pruned.issues] }
}

/**
 * Drops prerequisites that point nowhere (or at the node itself) and breaks cycles among `nodes` by dropping each
 * back edge, so `earlier` plus `nodes` is a DAG. Earlier rungs never depend on these nodes, so cycles lie within them.
 */
export function pruneEdges(nodes: GraphNode[], earlier: readonly GraphNode[]): { nodes: GraphNode[]; issues: AssembleIssue[] } {
  const issues: AssembleIssue[] = []
  const known = new Set([...earlier.map((n) => n.id), ...nodes.map((n) => n.id)])
  const byId = new Map<string, GraphNode>()
  for (const n of nodes) {
    const prerequisites = n.prerequisites.filter((p) => {
      if (p !== n.id && known.has(p)) return true
      issues.push({ kind: 'unknown_prereq', slug: n.id, prereq: p })
      return false
    })
    byId.set(n.id, { ...n, prerequisites })
  }
  const GREY = 1
  const BLACK = 2
  const color = new Map<string, number>()
  for (const start of byId.keys()) {
    if (color.has(start)) continue
    const stack: { id: string; next: number }[] = [{ id: start, next: 0 }]
    color.set(start, GREY)
    for (let frame = stack.at(-1); frame; frame = stack.at(-1)) {
      const node = byId.get(frame.id)
      const prereq = node?.prerequisites[frame.next]
      if (!node || prereq === undefined) {
        color.set(frame.id, BLACK)
        stack.pop()
        continue
      }
      if (!byId.has(prereq) || color.get(prereq) === BLACK) {
        frame.next++
      } else if (color.get(prereq) === GREY) {
        node.prerequisites = node.prerequisites.filter((p) => p !== prereq)
        issues.push({ kind: 'cycle', id: node.id, prereq })
      } else {
        frame.next++
        color.set(prereq, GREY)
        stack.push({ id: prereq, next: 0 })
      }
    }
  }
  return { nodes: nodes.map((n) => byId.get(n.id) ?? n), issues }
}
