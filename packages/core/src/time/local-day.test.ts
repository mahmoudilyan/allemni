import { describe, expect, it } from 'vitest'
import { localDayKey } from './local-day'

describe('localDayKey', () => {
  const at = new Date('2026-11-11T21:30:00Z')

  it('uses the learner timezone, not UTC', () => {
    expect(localDayKey(at, 'Europe/Istanbul')).toBe('2026-11-12')
  })

  it('gives the UTC day for the same instant in UTC', () => {
    expect(localDayKey(at, 'UTC')).toBe('2026-11-11')
  })

  it('23:50 and 00:10 local are different days even when UTC says same day', () => {
    // Istanbul is UTC+3: both instants fall on 2026-11-11 in UTC.
    expect(localDayKey(new Date('2026-11-11T20:50:00Z'), 'Europe/Istanbul')).toBe('2026-11-11')
    expect(localDayKey(new Date('2026-11-11T21:10:00Z'), 'Europe/Istanbul')).toBe('2026-11-12')
  })
})
