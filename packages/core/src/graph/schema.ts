import { z } from 'zod'
import { LOCALES, type Locale } from '../i18n/locales'

export const KNOWLEDGE_TYPES = ['memory', 'concept', 'procedure', 'skill'] as const
export type KnowledgeType = (typeof KNOWLEDGE_TYPES)[number]

export const NODE_TYPES = [
  'grammar', 'vocab_set', 'phrase_set', 'pronunciation', 'can_do',
  'listening', 'speaking', 'reading', 'writing', 'culture',
  'concept', 'procedure', 'fact_set', 'project',
] as const
export type NodeType = (typeof NODE_TYPES)[number]

export type Localized = Partial<Record<Locale, string>>

/** How a generated node is sourced: a fetched source (checked), a named one (cited), or none. */
export const NODE_SUPPORT = ['checked', 'cited', 'none'] as const
export type NodeSupport = (typeof NODE_SUPPORT)[number]

export interface LearnText {
  target: string
  gloss: Localized
  audio?: boolean
}

export interface GraphNode {
  id: string
  level: string
  type: NodeType
  knowledgeType: KnowledgeType
  title: Localized
  description: Localized
  examples: LearnText[]
  items: LearnText[]
  prerequisites: string[]
  canDoRefs: string[]
  tasks: Localized[]
  sources: string[]
  /** "A person reviewed it"; false on every generated node. */
  verified: boolean
  /** Only on generated nodes; the seed has none. */
  support?: NodeSupport
}

export interface Graph {
  subject: string
  targetLanguage: string | null
  version: number
  levels: string[]
  nodes: GraphNode[]
}

const LocalizedSchema = z.partialRecord(z.enum(LOCALES), z.string())

export const LearnTextSchema = z.object({
  target: z.string(),
  gloss: LocalizedSchema,
  audio: z.boolean().optional(),
})

// Id format is checked in validateGraph so a bad id becomes a `bad_id` issue, not a zod error.
export const GraphNodeSchema = z.object({
  id: z.string(),
  level: z.string(),
  type: z.enum(NODE_TYPES),
  knowledgeType: z.enum(KNOWLEDGE_TYPES),
  title: LocalizedSchema,
  description: LocalizedSchema,
  examples: z.array(LearnTextSchema),
  items: z.array(LearnTextSchema),
  prerequisites: z.array(z.string()),
  canDoRefs: z.array(z.string()),
  tasks: z.array(LocalizedSchema),
  sources: z.array(z.string()),
  verified: z.boolean(),
  support: z.enum(NODE_SUPPORT).optional(),
})

export const GraphSchema: z.ZodType<Graph> = z.object({
  subject: z.string().min(1),
  targetLanguage: z.string().nullable(),
  version: z.number().int().nonnegative(),
  levels: z.array(z.string()),
  nodes: z.array(GraphNodeSchema),
})
