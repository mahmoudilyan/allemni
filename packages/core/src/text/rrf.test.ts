import { describe, expect, it } from 'vitest'
import { rrf } from './rrf'

describe('rrf', () => {
  it('an id ranked in both lists wins', () => {
    expect(rrf([['a', 'b'], ['b', 'c']])[0]?.id).toBe('b')
  })

  it('scores are 1/(k + rank), summed across lists', () => {
    const [b, a] = rrf([['a', 'b'], ['b']], 60)
    expect(b).toEqual({ id: 'b', score: 1 / 62 + 1 / 61 })
    expect(a).toEqual({ id: 'a', score: 1 / 61 })
  })

  it('ties keep first appearance', () => {
    expect(rrf([['x'], ['y'], ['z']]).map((r) => r.id)).toEqual(['x', 'y', 'z'])
    expect(rrf([])).toEqual([])
  })
})
