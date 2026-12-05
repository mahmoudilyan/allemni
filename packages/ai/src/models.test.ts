import { describe, expect, it } from 'vitest'
import { MODEL_FOR, PRICE_USD_PER_MTOK, WEB_SEARCH_USD } from './models'

describe('MODEL_FOR', () => {
  it('validates with a different model than the one that generates', () => {
    expect(MODEL_FOR.validate).not.toBe(MODEL_FOR.generate)
  })

  it('pins full model IDs for every task', () => {
    expect(MODEL_FOR).toEqual({
      tutor: 'claude-sonnet-5-5',
      validate: 'claude-sonnet-5-5',
      research: 'claude-sonnet-5-5',
      plan: 'claude-sonnet-5-5',
      generate: 'claude-haiku-5-5',
      grade: 'claude-haiku-5-5',
      extract: 'claude-haiku-5-5',
      summarize: 'claude-haiku-5-5',
    })
  })
})

describe('prices', () => {
  it('has a positive input and output price for every model in use, and a positive web search price', () => {
    for (const model of new Set(Object.values(MODEL_FOR))) {
      const price = PRICE_USD_PER_MTOK[model]
      expect(price.input).toBeGreaterThan(0)
      expect(price.output).toBeGreaterThan(0)
    }
    expect(Object.keys(PRICE_USD_PER_MTOK).sort()).toEqual([...new Set(Object.values(MODEL_FOR))].sort())
    expect(WEB_SEARCH_USD).toBeGreaterThan(0)
  })
})
