import { describe, expect, test } from 'vitest'
import { createVad, type VadEvent } from './vad'

const RATE = 16_000
const FRAME = (RATE * 20) / 1000

// Deterministic noise, so a fixture never flakes on an unlucky frame.
function noise(seed: number) {
  let state = seed
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31
    return (state / 2 ** 31) * 2 - 1
  }
}

const amplitude = (dbfs: number) => 10 ** (dbfs / 20)

/** Uniform noise at an RMS of `dbfs`. */
function hiss(ms: number, dbfs: number, seed = 1): Float32Array {
  const next = noise(seed)
  const peak = amplitude(dbfs) * Math.sqrt(3)
  return Float32Array.from({ length: (RATE * ms) / 1000 }, () => peak * next())
}

/** A 220 Hz tone at an RMS of `dbfs`. */
function tone(ms: number, dbfs: number): Float32Array {
  const peak = amplitude(dbfs) * Math.SQRT2
  return Float32Array.from({ length: (RATE * ms) / 1000 }, (_, i) => peak * Math.sin((2 * Math.PI * 220 * i) / RATE))
}

function concat(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/** Feeds 20 ms frames and returns each non-'none' event with the time (ms) at the end of its frame. */
function run(samples: Float32Array, endSilenceMs = 1000): { event: VadEvent; atMs: number }[] {
  const vad = createVad({ endSilenceMs })
  const events: { event: VadEvent; atMs: number }[] = []
  for (let n = 0; (n + 1) * FRAME <= samples.length; n++) {
    const event = vad.push(samples.subarray(n * FRAME, (n + 1) * FRAME))
    if (event !== 'none') events.push({ event, atMs: (n + 1) * 20 })
  }
  return events
}

const QUIET = -60

describe('createVad', () => {
  test('2 s of silence raises nothing', () => {
    expect(run(hiss(2000, QUIET))).toEqual([])
  })

  test('a 1 s tone 20 dB over the floor starts within 200-260 ms and ends 1,000 ms after it stops', () => {
    const events = run(concat(hiss(500, QUIET), tone(1000, QUIET + 20), hiss(1500, QUIET, 2)))
    expect(events.map((e) => e.event)).toEqual(['speech_start', 'speech_end'])
    const [startMs = NaN, endMs = NaN] = events.map((e) => e.atMs)
    expect(startMs - 500).toBeGreaterThanOrEqual(200)
    expect(startMs - 500).toBeLessThanOrEqual(260)
    expect(endMs - 1500).toBeGreaterThanOrEqual(1000)
    expect(endMs - 1500).toBeLessThanOrEqual(1040)
  })

  test('a 150 ms click never starts speech', () => {
    expect(run(concat(hiss(500, QUIET), tone(150, QUIET + 30), hiss(1500, QUIET, 2)))).toEqual([])
  })

  test('5 s of steady noise (a fan) raises nothing once the floor adapts', () => {
    expect(run(hiss(5000, -30, 7))).toEqual([])
  })

  test('a 1.2 s mid-sentence pause is one utterance with a long pause and two with a normal one', () => {
    const sentence = concat(hiss(500, QUIET), tone(800, QUIET + 20), hiss(1200, QUIET, 2), tone(800, QUIET + 20), hiss(2000, QUIET, 3))
    expect(run(sentence, 1500).map((e) => e.event)).toEqual(['speech_start', 'speech_end'])
    expect(run(sentence, 1000).map((e) => e.event)).toEqual(['speech_start', 'speech_end', 'speech_start', 'speech_end'])
  })

  test('a dip in the first 300 ms of speech does not end it', () => {
    const stutter = concat(hiss(500, QUIET), tone(220, QUIET + 20), hiss(1000, QUIET, 2), tone(600, QUIET + 20), hiss(1500, QUIET, 3))
    const events = run(stutter)
    expect(events.map((e) => e.event)).toEqual(['speech_start', 'speech_end'])
    expect(events[1]?.atMs).toBeGreaterThan(500 + 220 + 1000 + 600)
  })

  test('floorDb reports the calibrated floor and reset() recalibrates', () => {
    const vad = createVad({ endSilenceMs: 1000 })
    const quiet = hiss(400, QUIET)
    for (let n = 0; (n + 1) * FRAME <= quiet.length; n++) vad.push(quiet.subarray(n * FRAME, (n + 1) * FRAME))
    expect(vad.floorDb()).toBeCloseTo(QUIET, 0)

    vad.reset()
    const loud = hiss(400, -30, 4)
    for (let n = 0; (n + 1) * FRAME <= loud.length; n++) vad.push(loud.subarray(n * FRAME, (n + 1) * FRAME))
    expect(vad.floorDb()).toBeCloseTo(-30, 0)
  })
})
