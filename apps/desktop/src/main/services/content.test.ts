import type { GraphNode } from '@allemni/core'
import { openDb, saveContent } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { generatedContentProvider, nodeContentProvider } from './content'
import { ensureSeedGraph } from './seed'

const node: GraphNode = {
  id: 'tr.a1.pronunciation.alphabet-letters',
  level: 'A1',
  type: 'pronunciation',
  knowledgeType: 'memory',
  title: { en: 'Alphabet' },
  description: { en: 'One sound per letter.' },
  examples: [],
  items: [],
  prerequisites: [],
  canDoRefs: [],
  tasks: [],
  sources: [],
  verified: false,
}

describe('nodeContentProvider', () => {
  it('nodeContentProvider returns en description with fallback=true for ar', async () => {
    expect(await nodeContentProvider.explanation(node, 'ar')).toEqual({
      text: 'One sound per letter.',
      lang: 'en',
      fallback: true,
      source: 'node',
    })
  })

  it('returns the locale description without fallback when present', async () => {
    const ar = { ...node, description: { en: 'One sound per letter.', ar: 'صوت واحد لكل حرف.' } }
    expect(await nodeContentProvider.explanation(ar, 'ar')).toEqual({
      text: 'صوت واحد لكل حرف.',
      lang: 'ar',
      fallback: false,
      source: 'node',
    })
  })

  it('returns null when the node has no description', async () => {
    expect(await nodeContentProvider.explanation({ ...node, description: {} }, 'ar')).toBeNull()
  })
})

describe('generatedContentProvider', () => {
  async function setup() {
    const db = await openDb({})
    const { graphId } = await ensureSeedGraph(db)
    return { db, graphId, provider: generatedContentProvider({ db, graphId: async () => graphId }) }
  }

  it('serves a stored explanation in the requested locale', async () => {
    const { db, graphId, provider } = await setup()
    const text = 'كل حرف في التركية له صوت واحد، مثل «cami».'
    await saveContent(db, [{ graphId, nodeId: node.id, locale: 'ar', kind: 'explanation', payload: { id: 'e1', text }, now: new Date() }])
    expect(await provider.explanation(node, 'ar')).toEqual({ text, lang: 'ar', fallback: false, source: 'generated' })
    expect(await provider.explanation(node, 'en')).toMatchObject({ source: 'node', text: 'One sound per letter.' })
  })

  it('falls back to the node description when nothing is stored', async () => {
    const { provider } = await setup()
    expect(await provider.explanation(node, 'ar')).toMatchObject({ source: 'node', fallback: true })
  })
})
