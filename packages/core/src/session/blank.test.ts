import { describe, expect, test } from 'vitest'
import { BLANK_DURATION_MS, BLANK_INTERVAL_MS, blankDue, IDLE_RESET_MS, noteActivity, startClock } from './blank'

describe('blank breaks', () => {
  test('the interval sits in the 2 to 5 minute window and the rest lasts 10 to 15 seconds', () => {
    expect(BLANK_INTERVAL_MS).toBeGreaterThanOrEqual(2 * 60_000)
    expect(BLANK_INTERVAL_MS).toBeLessThanOrEqual(5 * 60_000)
    expect(BLANK_DURATION_MS).toBeGreaterThanOrEqual(10_000)
    expect(BLANK_DURATION_MS).toBeLessThanOrEqual(15_000)
  })

  test('due once the interval has passed since the last rest', () => {
    const last = 1_000_000
    expect(blankDue(last, last + BLANK_INTERVAL_MS - 1)).toBe(false)
    expect(blankDue(last, last + BLANK_INTERVAL_MS)).toBe(true)
  })

  test('a clock that moved backwards is never due', () => {
    expect(blankDue(1_000_000, 0)).toBe(false)
  })

  test('steady interaction keeps the clock running, so a rest falls due', () => {
    let clock = startClock(0)
    for (let at = 20_000; at <= BLANK_INTERVAL_MS; at += 20_000) clock = noteActivity(clock, at)
    expect(clock.since).toBe(0)
    expect(blankDue(clock.since, BLANK_INTERVAL_MS)).toBe(true)
  })

  test('more than a minute idle is not practice: the clock starts again at the next interaction', () => {
    let clock = noteActivity(startClock(0), 30_000)
    clock = noteActivity(clock, 30_000 + IDLE_RESET_MS)
    expect(clock.since).toBe(0)
    const back = 30_000 + IDLE_RESET_MS + 120_000
    clock = noteActivity(clock, back + IDLE_RESET_MS + 1)
    expect(clock).toEqual({ since: back + IDLE_RESET_MS + 1, lastActive: back + IDLE_RESET_MS + 1 })
    expect(blankDue(clock.since, back + IDLE_RESET_MS + 1)).toBe(false)
  })
})
