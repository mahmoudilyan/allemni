import { z } from 'zod'
import { KNOWLEDGE_TYPES, NODE_TYPES, type Graph, type GraphNode, type LearnText } from './schema'
import { validateGraph, type GraphIssue } from './validate'

export class GraphImportError extends Error {
  constructor(readonly issues: GraphIssue[]) {
    super(`Research graph is invalid:\n${issues.map((i) => JSON.stringify(i)).join('\n')}`)
    this.name = 'GraphImportError'
  }
}

const ResearchTextSchema = z.object({ tr: z.string(), en: z.string(), audio: z.boolean().optional() })

// The research pipeline wrote `procedural` on some nodes; it means `procedure`.
const ResearchKnowledgeSchema = z
  .enum([...KNOWLEDGE_TYPES, 'procedural'])
  .transform((k) => (k === 'procedural' ? 'procedure' : k))

const ResearchNodeSchema = z.object({
  id: z.string(),
  level: z.string(),
  type: z.enum(NODE_TYPES),
  knowledge_type: ResearchKnowledgeSchema,
  title: z.string(),
  description: z.string(),
  examples: z.array(ResearchTextSchema),
  items: z.array(ResearchTextSchema).default([]),
  prerequisites: z.array(z.string()),
  can_do_refs: z.array(z.string()),
  tasks: z.array(z.string()),
  sources: z.array(z.string()),
})

const ResearchGraphSchema = z.object({
  levels: z.array(z.union([z.string(), z.object({ level: z.string() }).transform((l) => l.level)])),
  nodes: z.array(ResearchNodeSchema),
})

type ResearchText = z.infer<typeof ResearchTextSchema>
type ResearchNode = z.infer<typeof ResearchNodeSchema>

export interface ImportOptions {
  subject: string
  targetLanguage: string
  version: number
}

/** Converts research/turkish-graph/graph.json into a validated core Graph. Throws GraphImportError. */
export function importResearchGraph(raw: unknown, opts: ImportOptions): Graph {
  const parsed = ResearchGraphSchema.safeParse(raw)
  if (!parsed.success) {
    throw new GraphImportError(
      parsed.error.issues.map((i) => ({ kind: 'schema', path: i.path.join('.'), message: i.message })),
    )
  }

  const graph: Graph = {
    subject: opts.subject,
    targetLanguage: opts.targetLanguage,
    version: opts.version,
    levels: parsed.data.levels,
    nodes: parsed.data.nodes.map(toNode),
  }

  const result = validateGraph(graph)
  if (!result.ok) throw new GraphImportError(result.issues)
  return result.graph
}

function toNode(n: ResearchNode): GraphNode {
  return {
    // Research ids are not all lowercase (e.g. `ki-dAki`); the id pattern requires it.
    id: n.id.toLowerCase(),
    level: n.level,
    type: n.type,
    knowledgeType: n.knowledge_type,
    title: { en: n.title },
    description: { en: n.description },
    examples: n.examples.map(toLearnText),
    items: n.items.map(toLearnText),
    prerequisites: n.prerequisites.map((p) => p.toLowerCase()),
    canDoRefs: n.can_do_refs,
    tasks: n.tasks.map((t) => ({ en: t })),
    sources: n.sources,
    // Nothing is verified until the Plan 5 sign-off.
    verified: false,
  }
}

function toLearnText(t: ResearchText): LearnText {
  const text: LearnText = { target: t.tr, gloss: { en: t.en } }
  if (t.audio !== undefined) text.audio = t.audio
  return text
}
