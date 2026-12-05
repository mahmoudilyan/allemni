import { daysOf, defaultWeekStart, type Locale, type Weekday, type WeekStart, weekOrder } from '@allemni/core'
import { useLocale } from 'use-intl'
import { useAppState } from '../../app/useAppState'

export type WeekdayWidth = 'long' | 'short' | 'narrow'

/** 2026-11-16 was a Monday: weekday `d` is that day plus `d` days, read in UTC so no zone moves it. */
const MONDAY = Date.UTC(2026, 10, 16)

/** A weekday's name in the interface language, from `Intl` (never a hard-coded list). */
export function weekdayName(locale: string, d: Weekday, width: WeekdayWidth): string {
  return new Intl.DateTimeFormat(locale, { weekday: width, timeZone: 'UTC' }).format(new Date(MONDAY + d * 86_400_000))
}

export type Weekdays = {
  /** The seven weekdays from the learner's first day of the week. */
  order: Weekday[]
  name(d: Weekday, width: WeekdayWidth): string
  /** A plan's days in week order, as a list: "Mon, Tue, Wed". */
  list(days: number, width?: WeekdayWidth): string
  /** A plan's days, shortest first: every day, a run in week order ("Mon"–"Fri"), up to two days by name, else their letters. */
  compact(days: number): CompactDays
}

export type CompactDays = { kind: 'every' } | { kind: 'range'; from: string; to: string } | { kind: 'list'; text: string }

export function weekdays(locale: string, start: WeekStart): Weekdays {
  const order = weekOrder(start)
  const name = (d: Weekday, width: WeekdayWidth) => weekdayName(locale, d, width)
  const list = (days: number, width: WeekdayWidth = 'short') => {
    const on = new Set(daysOf(days))
    return new Intl.ListFormat(locale, { style: 'short', type: 'unit' }).format(order.filter((d) => on.has(d)).map((d) => name(d, width)))
  }
  const compact = (days: number): CompactDays => {
    const on = new Set(daysOf(days))
    const picked = order.filter((d) => on.has(d))
    if (picked.length === order.length) return { kind: 'every' }
    const first = picked[0]
    const last = picked.at(-1)
    if (first === undefined || last === undefined) return { kind: 'list', text: '' }
    const start = order.indexOf(first)
    if (picked.length >= 3 && picked.every((d, i) => order[start + i] === d)) return { kind: 'range', from: name(first, 'short'), to: name(last, 'short') }
    if (picked.length <= 2) return { kind: 'list', text: list(days) }
    // A zero-width non-joiner between letters: Arabic day letters must not join into a word.
    return { kind: 'list', text: picked.map((d) => name(d, 'narrow')).join('‌') }
  }
  return { order, name, list, compact }
}

/** The learner's week: their week start (the setting, else the interface language's) and weekday names. */
export function useWeekdays(): Weekdays {
  const locale = useLocale() as Locale
  const start = useAppState().data?.user?.weekStart ?? defaultWeekStart(locale)
  return weekdays(locale, start)
}
