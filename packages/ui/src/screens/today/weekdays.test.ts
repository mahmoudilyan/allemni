import { maskOf } from '@allemni/core'
import { describe, expect, test } from 'vitest'
import { weekdayName, weekdays } from './weekdays'

describe('weekdays', () => {
  test('names come from Intl in the interface language, Monday = 0', () => {
    expect(weekdayName('en', 0, 'long')).toBe('Monday')
    expect(weekdayName('en', 5, 'short')).toBe('Sat')
    expect(weekdayName('en', 6, 'narrow')).toBe('S')
    expect(weekdayName('ar', 5, 'long')).toBe(new Intl.DateTimeFormat('ar', { weekday: 'long', timeZone: 'UTC' }).format(new Date('2026-11-21T12:00:00Z')))
  })

  test('the order follows the week start', () => {
    expect(weekdays('en', 'mon').order).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(weekdays('ar', 'sat').order).toEqual([5, 6, 0, 1, 2, 3, 4])
    expect(weekdays('en', 'sun').order).toEqual([6, 0, 1, 2, 3, 4, 5])
  })

  test('a plan’s days read as a list in week order', () => {
    expect(weekdays('en', 'mon').list(maskOf([0, 1, 2, 3, 4]))).toBe('Mon, Tue, Wed, Thu, Fri')
    expect(weekdays('en', 'sat').list(maskOf([0, 5]))).toBe('Sat, Mon')
    expect(weekdays('en', 'mon').list(maskOf([6]), 'long')).toBe('Sunday')
  })

  test('compact: every day, a run as a range, one or two days by name, else letters', () => {
    const en = weekdays('en', 'mon')
    expect(en.compact(maskOf([0, 1, 2, 3, 4, 5, 6]))).toEqual({ kind: 'every' })
    expect(en.compact(maskOf([0, 1, 2, 3, 4]))).toEqual({ kind: 'range', from: 'Mon', to: 'Fri' })
    expect(en.compact(maskOf([1, 2, 3]))).toEqual({ kind: 'range', from: 'Tue', to: 'Thu' })
    expect(en.compact(maskOf([5, 6]))).toEqual({ kind: 'list', text: 'Sat, Sun' })
    expect(en.compact(maskOf([2]))).toEqual({ kind: 'list', text: 'Wed' })
    expect(en.compact(maskOf([0, 2, 4]))).toEqual({ kind: 'list', text: ['M', 'W', 'F'].join('‌') })
    // A run follows the learner's week: Sat–Wed is one with a Saturday start, not with a Monday one.
    expect(weekdays('en', 'sat').compact(maskOf([5, 6, 0, 1, 2]))).toEqual({ kind: 'range', from: 'Sat', to: 'Wed' })
    expect(en.compact(maskOf([5, 6, 0, 1, 2])).kind).toBe('list')
  })
})
