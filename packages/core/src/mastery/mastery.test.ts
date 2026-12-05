import { describe, expect, it } from 'vitest'
import { type Evidence, isMastered, masteryScore } from './mastery'

const now = new Date('2026-11-11T12:00:00Z')
const concept = { id: 'tr.a1.grammar.vowel-harmony-2way', knowledgeType: 'concept' } as const
const skill = { id: 'tr.a1.can_do.order-coffee', knowledgeType: 'skill' } as const

let seq = 0
function ev(over: Partial<Evidence>): Evidence {
  seq += 1
  return {
    id: `e${seq}`,
    nodeId: concept.id,
    source: 'review',
    correct: true,
    checked: true,
    sessionDay: '2026-11-11',
    at: now,
    ...over,
  }
}

function tenAnswers(days: string[]): Evidence[] {
  return Array.from({ length: 10 }, (_, i) =>
    ev({ correct: i !== 0, sessionDay: days[i % days.length] }),
  )
}

describe('mastery', () => {
  it('0.9 accuracy on one day is not mastered', () => {
    const evidence = tenAnswers(['2026-11-11'])
    expect(masteryScore(evidence, now)).toBeCloseTo(0.9)
    expect(isMastered(concept, evidence, now)).toBe(false)
  })

  it('0.9 accuracy across two days is mastered', () => {
    const evidence = tenAnswers(['2026-11-10', '2026-11-11'])
    expect(isMastered(concept, evidence, now)).toBe(true)
  })

  it('old wrong answers weigh less than recent right ones', () => {
    const oldWrong = ev({ correct: false, at: new Date('2026-10-14T12:00:00Z') }) // 28 days: weight 0.25
    const recentRight = ev({ correct: true, at: now }) // weight 1
    expect(masteryScore([oldWrong, recentRight], now)).toBeCloseTo(1 / 1.25)
  })

  it('skill node mastered only by checked correct task', () => {
    const reviews = tenAnswers(['2026-11-10', '2026-11-11']).map((e) => ({ ...e, nodeId: skill.id }))
    expect(isMastered(skill, reviews, now)).toBe(false)
    expect(isMastered(skill, [ev({ nodeId: skill.id, source: 'task', correct: false })], now)).toBe(false)
    expect(isMastered(skill, [ev({ nodeId: skill.id, source: 'task' })], now)).toBe(true)
  })

  it('self-reported task (checked=false) does not master', () => {
    expect(isMastered(skill, [ev({ nodeId: skill.id, source: 'task', checked: false })], now)).toBe(false)
    const selfReported = tenAnswers(['2026-11-10', '2026-11-11']).map((e) => ({ ...e, checked: false }))
    expect(isMastered(concept, selfReported, now)).toBe(false)
  })
})
