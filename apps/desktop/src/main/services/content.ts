import type { TutorTextDTO } from '@allemni/contract'
import type { GraphNode, Locale } from '@allemni/core'
import { type Db, getContent } from '@allemni/db'

/** The port Plan 3 replaces with generated, validated text. */
export interface ContentProvider {
  explanation(node: GraphNode, locale: Locale): Promise<TutorTextDTO | null>
}

/** Serves the node's own description, falling back to English. */
export const nodeContentProvider: ContentProvider = {
  async explanation(node, locale) {
    const own = node.description[locale]
    if (own) return { text: own, lang: locale, fallback: false, source: 'node' }
    const en = node.description.en
    if (en) return { text: en, lang: 'en', fallback: locale !== 'en', source: 'node' }
    return null
  },
}

/** A stored explanation's payload. Pre-generation writes it only after the validator passes. */
export interface ExplanationPayload {
  id: string
  text: string
}

/** Serves a stored generated explanation in the locale, else the node's own description. */
export function generatedContentProvider(a: { db: Db; graphId: () => Promise<string> }): ContentProvider {
  return {
    async explanation(node, locale) {
      const rows = await getContent(a.db, { graphId: await a.graphId(), nodeIds: [node.id], locale, kind: 'explanation' })
      const text = rows.map((r) => r.payload['text']).find((t): t is string => typeof t === 'string' && t.trim() !== '')
      if (text !== undefined) return { text, lang: locale, fallback: false, source: 'generated' }
      return nodeContentProvider.explanation(node, locale)
    },
  }
}
