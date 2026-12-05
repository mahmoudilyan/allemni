import { describe, expect, it } from 'vitest'
import {
  daysOf, defaultWeekStart, EVERY_DAY, isDays, maskOf, nextOnDay, onDay, toggleDay, WEEK_STARTS, weekdayOf, WEEKDAYS, weekOrder, WORKDAYS,
} from './days'

describe('days', () => {
  it('the bitmask is Mon = bit 0 … Sun = bit 6', () => {
    expect(WEEKDAYS).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(EVERY_DAY).toBe(127)
    expect(WORKDAYS).toBe(31)
    expect(maskOf([0, 1, 2, 3, 4])).toBe(31)
    expect(maskOf([])).toBe(0)
    expect(maskOf([6, 6])).toBe(64)
    expect(daysOf(31)).toEqual([0, 1, 2, 3, 4])
    expect(daysOf(EVERY_DAY)).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(onDay(31, 5)).toBe(false)
    expect(onDay(31, 4)).toBe(true)
  })

  it('toggleDay turns one day on or off, never the last one off', () => {
    expect(toggleDay(31, 5)).toBe(63)
    expect(toggleDay(31, 0)).toBe(30)
    expect(toggleDay(1, 0)).toBe(1)
  })

  it('isDays: an int in 1..127', () => {
    expect(isDays(1)).toBe(true)
    expect(isDays(127)).toBe(true)
    expect(isDays(0)).toBe(false)
    expect(isDays(128)).toBe(false)
    expect(isDays(1.5)).toBe(false)
    expect(isDays(-1)).toBe(false)
  })

  it("weekdayOf is the learner's weekday in their time zone", () => {
    const at = new Date('2026-11-14T22:30:00Z') // Saturday in UTC
    expect(weekdayOf(at, 'Europe/Istanbul')).toBe(6) // already Sunday
    expect(weekdayOf(at, 'America/New_York')).toBe(5) // still Saturday
    expect(weekdayOf(new Date('2026-11-16T12:00:00Z'), 'UTC')).toBe(0) // Monday
  })

  it('nextOnDay: the next day the plan is on after today', () => {
    expect(nextOnDay(31, 5)).toEqual({ weekday: 0, inDays: 2 })
    expect(nextOnDay(31, 0)).toEqual({ weekday: 1, inDays: 1 })
    expect(nextOnDay(maskOf([3]), 3)).toEqual({ weekday: 3, inDays: 7 })
    expect(nextOnDay(maskOf([0]), 6)).toEqual({ weekday: 0, inDays: 1 })
  })

  it('weekOrder starts the week on its first day; the default follows the language', () => {
    expect(WEEK_STARTS).toEqual(['mon', 'sat', 'sun'])
    expect(weekOrder('mon')).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(weekOrder('sat')).toEqual([5, 6, 0, 1, 2, 3, 4])
    expect(weekOrder('sun')).toEqual([6, 0, 1, 2, 3, 4, 5])
    expect(defaultWeekStart('ar')).toBe('sat')
    expect(defaultWeekStart('en')).toBe('mon')
  })
})
