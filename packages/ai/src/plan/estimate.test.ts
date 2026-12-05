import { describe, expect, it } from 'vitest'
import { estimatePlan, PLAN_TOKENS, planCallUsd } from './estimate'

describe('estimatePlan', () => {
  it('is a range above zero', () => {
    const e = estimatePlan({ kind: 'language', rungs: 2, web: true })
    expect(e.usd.low).toBeGreaterThan(0)
    expect(e.usd.high).toBeGreaterThanOrEqual(e.usd.low)
    expect(e.minutes.low).toBeGreaterThan(0)
    expect(e.minutes.high).toBeGreaterThanOrEqual(e.minutes.low)
  })

  it('two rungs cost more than one, and the web costs more than no web', () => {
    const one = estimatePlan({ kind: 'language', rungs: 1, web: false })
    const two = estimatePlan({ kind: 'language', rungs: 2, web: false })
    expect(two.usd.low).toBeGreaterThan(one.usd.low)
    expect(two.usd.high).toBeGreaterThan(one.usd.high)
    const web = estimatePlan({ kind: 'language', rungs: 2, web: true })
    expect(web.usd.high).toBeGreaterThan(two.usd.high)
    expect(web.minutes.high).toBeGreaterThan(two.minutes.high)
  })

  it('a topic stage costs less than a language level', () => {
    expect(estimatePlan({ kind: 'topic', rungs: 1, web: false }).usd.high).toBeLessThan(estimatePlan({ kind: 'language', rungs: 1, web: false }).usd.high)
  })

  it('counts 1 + 3 calls per rung at the high end', () => {
    expect(estimatePlan({ kind: 'language', rungs: 2, web: true }).calls).toBe(7)
    expect(estimatePlan({ kind: 'topic', rungs: 1, web: false }).calls).toBe(4)
  })
  it('matches what live runs cost (2026-11-15): a 26-topic critic call $0.12, a Spanish draft $0.31 before its critic', () => {
    const rung = PLAN_TOKENS.languageRung
    const critic = planCallUsd('validate', rung.input + rung.output, PLAN_TOKENS.criticOutput.language)
    expect(critic).toBeGreaterThan(0.12 * 0.8)
    expect(critic).toBeLessThan(0.12 * 1.3)
    const beforeCritic = estimatePlan({ kind: 'language', rungs: 1, web: true }).usd.high - critic - planCallUsd('plan', rung.input + rung.output, Math.round(rung.output * PLAN_TOKENS.repairShare))
    expect(beforeCritic).toBeGreaterThan(0.31 * 0.8)
    expect(beforeCritic).toBeLessThan(0.31 * 1.3)
  })
})
