import {
  assembleRung,
  cleanCap,
  pruneEdges,
  referenceCoverage,
  safeUrl,
  type AssembleIssue,
  type GraphNode,
  type PlanSource,
  type ReferenceTopic,
} from '@allemni/core'
import type { LlmErrorCode, LlmPort, LlmResult } from '../port'
import {
  criticPrompt,
  criticSchema,
  repairPrompt,
  RepairSchema,
  rungPrompt,
  rungSchema,
  sourcesPrompt,
  SourcesSchema,
  toDraft,
  type PlanBrief,
} from './prompts'

/** Every pipeline step reports what its calls cost, failed or not. */
export type StepResult<T> = { ok: true; value: T; usd: number } | { ok: false; error: LlmErrorCode; usd: number; detail?: string }

export const WEB_MAX_USES = 6

const costOf = (r: LlmResult<unknown>) => r.usage?.costUsd ?? 0

/** Compares URLs the way the browser would (`https://a.example` = `https://a.example/`). */
function normalUrl(url: string): string {
  try {
    return new URL(url).href
  } catch {
    return url
  }
}

export interface FoundSources {
  name: string
  code: string
  intro: string
  sources: PlanSource[]
}

/**
 * One `research` call; with `web` it may search and fetch (at most 6 uses). A source is `checked` only if its URL is
 * among the URLs the adapter saw WebFetch fetch without error; nothing the model says counts. If the call fails with
 * `unavailable` while the web was on, it is retried once without the web, and then every source is only cited.
 */
export async function findSources(
  llm: LlmPort,
  a: PlanBrief & { rungs: string[]; web: boolean; signal?: AbortSignal },
): Promise<StepResult<FoundSources>> {
  let usd = 0
  const call = async (web: boolean) => {
    const r = await llm.json({ task: 'research', schema: SourcesSchema, signal: a.signal, ...sourcesPrompt({ ...a, web }), ...(web ? { web: { maxUses: WEB_MAX_USES } } : {}) })
    usd += costOf(r)
    return r
  }
  if (a.signal?.aborted) return { ok: false, error: 'aborted', usd }
  let r = await call(a.web)
  if (!r.ok && r.error === 'unavailable' && a.web && !a.signal?.aborted) r = await call(false)
  if (!r.ok) return { ok: false, error: r.error, usd, ...(r.detail !== undefined && { detail: r.detail }) }
  const fetched = new Set((r.fetched ?? []).map(normalUrl))
  const seen = new Set<string>()
  const sources: PlanSource[] = []
  for (const s of r.value.sources) {
    if (seen.has(s.id)) continue
    seen.add(s.id)
    const url = safeUrl(s.url)
    sources.push({
      id: s.id,
      title: cleanCap(s.title, 160),
      publisher: s.publisher ? cleanCap(s.publisher, 80) || null : null,
      url,
      kind: s.kind,
      checked: url !== null && fetched.has(normalUrl(url)),
    })
  }
  return { ok: true, usd, value: { name: cleanCap(r.value.name, 60), code: r.value.code, intro: cleanCap(r.value.intro, 300), sources } }
}

export interface RungInput extends PlanBrief {
  /** Graph id prefix: the language code, or the topic graph's `t…` prefix. */
  prefix: string
  level: string
  sources: PlanSource[]
  earlier: GraphNode[]
  /** Turkish only: the bundled course's core topics of this level; else empty. */
  reference: ReferenceTopic[]
  /** Turkish only: every seed id, so a new topic never takes one by accident. */
  reserved?: readonly string[]
  signal?: AbortSignal
}

export interface WrittenRung {
  nodes: GraphNode[]
  issues: AssembleIssue[]
}

/** One `plan` call that writes a level or stage, then `assembleRung`. */
export async function writeRung(llm: LlmPort, a: RungInput): Promise<StepResult<WrittenRung>> {
  if (a.signal?.aborted) return { ok: false, error: 'aborted', usd: 0 }
  const r = await llm.json({ task: 'plan', schema: rungSchema(a.kind), signal: a.signal, ...rungPrompt(a) })
  const usd = costOf(r)
  if (!r.ok) return { ok: false, error: r.error, usd, ...(r.detail !== undefined && { detail: r.detail }) }
  const out = assembleRung({ ...a, drafts: r.value.nodes.map(toDraft) })
  return { ok: true, usd, value: out }
}

export interface CriticInput extends Pick<PlanBrief, 'kind' | 'language' | 'locale'> {
  prefix: string
  level: string
  nodes: GraphNode[]
  earlier: GraphNode[]
  sources: PlanSource[]
  reference: ReferenceTopic[]
  signal?: AbortSignal
}

export interface CriticResult {
  nodes: GraphNode[]
  dropped: number
  fixed: number
  /** Topics with no source (`support: 'none'`). */
  unverified: number
  /** Reference ids covered and missing, computed from the nodes, not from the model's word. */
  covered: string[]
  missing: string[]
  issues: AssembleIssue[]
}

/**
 * One `validate` call. `drop` removes a topic and the edges to it; `fix` replaces it with the corrected topic,
 * re-assembled under the same id. Then the reference coverage is computed by id.
 */
export async function criticRung(llm: LlmPort, a: CriticInput): Promise<StepResult<CriticResult>> {
  if (a.signal?.aborted) return { ok: false, error: 'aborted', usd: 0 }
  const r = await llm.json({ task: 'validate', schema: criticSchema(a.kind), signal: a.signal, ...criticPrompt(a) })
  const usd = costOf(r)
  if (!r.ok) return { ok: false, error: r.error, usd, ...(r.detail !== undefined && { detail: r.detail }) }
  const verdicts = new Map(r.value.nodes.map((v) => [v.id, v]))
  const issues: AssembleIssue[] = []
  let dropped = 0
  let fixed = 0
  const kept: GraphNode[] = []
  for (const node of a.nodes) {
    const v = verdicts.get(node.id)
    if (v?.verdict === 'drop') {
      dropped++
      continue
    }
    if (v?.verdict === 'fix' && v.fixed) {
      const others = a.nodes.filter((n) => n.id !== node.id)
      const out = assembleRung({ ...a, drafts: [toDraft(v.fixed)], earlier: [...a.earlier, ...others], reference: [], forceIds: [node.id] })
      const replacement = out.nodes[0]
      if (replacement) {
        fixed++
        issues.push(...out.issues)
        kept.push(replacement)
        continue
      }
    }
    kept.push(node)
  }
  const pruned = pruneEdges(kept, a.earlier)
  issues.push(...pruned.issues)
  const { covered, missing } = referenceCoverage(pruned.nodes, a.reference)
  return {
    ok: true,
    usd,
    value: { nodes: pruned.nodes, dropped, fixed, unverified: pruned.nodes.filter((n) => n.support === 'none').length, covered, missing, issues },
  }
}

export interface RepairInput extends RungInput {
  /** The rung so far. */
  nodes: GraphNode[]
  /** The reference topics it lacks. */
  missing: ReferenceTopic[]
}

/** One `plan` call that writes only the missing reference topics, assembled and merged into the rung. */
export async function repairRung(llm: LlmPort, a: RepairInput): Promise<StepResult<WrittenRung>> {
  if (a.signal?.aborted) return { ok: false, error: 'aborted', usd: 0 }
  const r = await llm.json({ task: 'plan', schema: RepairSchema, signal: a.signal, ...repairPrompt(a) })
  const usd = costOf(r)
  if (!r.ok) return { ok: false, error: r.error, usd, ...(r.detail !== undefined && { detail: r.detail }) }
  const out = assembleRung({ ...a, drafts: r.value.nodes.map(toDraft), earlier: [...a.earlier, ...a.nodes], reference: a.missing })
  return { ok: true, usd, value: { nodes: [...a.nodes, ...out.nodes], issues: out.issues } }
}
