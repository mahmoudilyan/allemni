import { describe, expect, it } from 'vitest'
import type { Graph, GraphNode } from '../graph/schema'
import type { Evidence } from '../mastery/mastery'
import { type AchievementKey, evaluateAchievements } from './achievements'

const now = new Date('2026-11-11T12:00:00Z')
const COFFEE = 'tr.a1.can_do.order-coffee'
const GREET = 'tr.a1.can_do.greet'
const DIRECTIONS = 'tr.a2.can_do.ask-directions'

function canDo(id: string, level: string): GraphNode {
  return {
    id,
    level,
    type: 'can_do',
    knowledgeType: 'skill',
    title: { en: id },
    description: {},
    examples: [],
    items: [],
    prerequisites: [],
    canDoRefs: [],
    tasks: [{ en: 'do it' }],
    sources: [],
    verified: true,
  }
}

const graph: Graph = {
  subject: 'turkish',
  targetLanguage: 'tr',
  version: 1,
  levels: ['a1', 'a2'],
  nodes: [canDo(COFFEE, 'a1'), canDo(GREET, 'a1'), canDo(DIRECTIONS, 'a2')],
}

let seq = 0
function task(nodeId: string, over: Partial<Evidence> = {}): Evidence {
  seq += 1
  return { id: `e${seq}`, nodeId, source: 'task', correct: true, checked: true, sessionDay: '2026-11-11', at: now, ...over }
}

function evaluate(evidence: Evidence[], already: AchievementKey[] = []) {
  return evaluateAchievements({ graph, evidence, now, already: new Set(already) })
}

describe('evaluateAchievements', () => {
  it('mastered can_do unlocks can_do key', () => {
    const keys = evaluate([task(COFFEE)])
    expect(keys).toContain(`can_do:${COFFEE}`)
    expect(keys).toContain(`task_done:${COFFEE}`)
    expect(keys).not.toContain(`can_do:${GREET}`)
  })

  it('self-reported task unlocks nothing', () => {
    expect(evaluate([task(COFFEE, { checked: false }), task(GREET, { checked: false })])).toEqual([])
    expect(evaluate([task(COFFEE, { correct: false })])).toEqual([])
  })

  it('level_complete only when all can_do of level mastered', () => {
    expect(evaluate([task(COFFEE)])).not.toContain('level_complete:a1')
    const keys = evaluate([task(COFFEE), task(GREET)])
    expect(keys).toContain('level_complete:a1')
    expect(keys).not.toContain('level_complete:a2')
  })

  it('already-unlocked keys are not returned again', () => {
    const keys = evaluate([task(COFFEE), task(GREET)], [`can_do:${COFFEE}`, `task_done:${COFFEE}`])
    expect(keys.sort()).toEqual([`can_do:${GREET}`, 'level_complete:a1', `task_done:${GREET}`])
  })
})
