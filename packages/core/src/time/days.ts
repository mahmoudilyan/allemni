import type { Locale } from '../i18n/locales'

/** Monday = 0 … Sunday = 6, as the bitmask's bits. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6
export const WEEKDAYS: readonly Weekday[] = [0, 1, 2, 3, 4, 5, 6]
/** 127: existing plans, and a direct caller that leaves days out. */
export const EVERY_DAY = 0b1111111
/** 31, Mon–Fri: the New plan window's preselection. */
export const WORKDAYS = 0b0011111
export const WEEK_STARTS = ['mon', 'sat', 'sun'] as const
export type WeekStart = (typeof WEEK_STARTS)[number]

/** An int in 1..127: at least one day. */
export function isDays(mask: number): boolean {
  return Number.isInteger(mask) && mask >= 1 && mask <= EVERY_DAY
}

export function onDay(days: number, weekday: Weekday): boolean {
  return (days & (1 << weekday)) !== 0
}

/** The days a mask holds, ascending. */
export function daysOf(days: number): Weekday[] {
  return WEEKDAYS.filter((d) => onDay(days, d))
}

export function maskOf(days: readonly Weekday[]): number {
  return days.reduce<number>((mask, d) => mask | (1 << d), 0)
}

/** Turns one day on or off; turning off the last day returns `days` unchanged. */
export function toggleDay(days: number, weekday: Weekday): number {
  const next = days ^ (1 << weekday)
  return next === 0 ? days : next
}

const SHORT: Record<string, Weekday> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }

/** The learner's weekday at `at` in their IANA time zone. */
export function weekdayOf(at: Date, timeZone: string): Weekday {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(at)
  const day = SHORT[name]
  if (day === undefined) throw new Error(`Unknown weekday ${name}`)
  return day
}

/** The plan's next day after `today`: 1 = tomorrow … 7 = the same weekday next week (a plan on only today's weekday). */
export function nextOnDay(days: number, today: Weekday): { weekday: Weekday; inDays: number } {
  for (let inDays = 1; inDays <= 7; inDays++) {
    const weekday = ((today + inDays) % 7) as Weekday
    if (onDay(days, weekday)) return { weekday, inDays }
  }
  // An empty mask has no next day; a plan always has one (1..127), so this is the week after.
  return { weekday: today, inDays: 7 }
}

const FIRST: Record<WeekStart, Weekday> = { mon: 0, sat: 5, sun: 6 }

/** The seven weekdays from the week's first day: `sat` → [5, 6, 0, 1, 2, 3, 4]. */
export function weekOrder(start: WeekStart): Weekday[] {
  return WEEKDAYS.map((d) => ((FIRST[start] + d) % 7) as Weekday)
}

/** Saturday for Arabic, else Monday. */
export function defaultWeekStart(locale: Locale): WeekStart {
  return locale === 'ar' ? 'sat' : 'mon'
}
