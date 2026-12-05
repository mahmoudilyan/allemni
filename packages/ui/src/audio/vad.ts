/** Energy-based voice activity detection. Pure, so it runs inside the audio worklet and in tests alike. */

export type VadEvent = 'none' | 'speech_start' | 'speech_end'

export type VadOptions = {
  frameMs?: number
  /** Speech starts this far over the noise floor... */
  startDb?: number
  /** ...and ends once it stays under the floor plus this. */
  stopDb?: number
  /** Quiet inside the first stretch of speech never ends it, so "Ben…" isn't cut at the first breath. */
  minSpeechMs?: number
  /** How long a sound must stay loud to count as speech; shorter is a click. */
  startMs?: number
  /** How long the learner may pause before the turn ends. */
  endSilenceMs: number
}

export type Vad = {
  push(frame: Float32Array): VadEvent
  reset(): void
  floorDb(): number
}

/** What the worklet posts for each frame: its samples and the VAD's verdict on them. */
export type VadFrame = { samples: Float32Array; event: VadEvent }

export const VAD_FRAME_MS = 20
export const VAD_START_MS = 200

const CALIBRATION_MS = 300
// While quiet the floor drifts toward each frame; ~1 s to settle on a new room level.
const FLOOR_ADAPT = 0.05
// Digital silence has no level; clamping keeps the floor finite.
const SILENT_DB = -100

function levelDb(frame: Float32Array): number {
  let sum = 0
  for (const sample of frame) sum += sample * sample
  return Math.max(SILENT_DB, 10 * Math.log10(sum / Math.max(1, frame.length)))
}

type Phase =
  | { kind: 'calibrating'; frames: number }
  | { kind: 'quiet'; loudFrames: number }
  | { kind: 'speech'; sinceOnset: number; quietFrames: number }

export function createVad({
  frameMs = VAD_FRAME_MS,
  startDb = 12,
  stopDb = 6,
  minSpeechMs = 300,
  startMs = VAD_START_MS,
  endSilenceMs,
}: VadOptions): Vad {
  const frames = (ms: number) => Math.ceil(ms / frameMs)
  const calibrationFrames = frames(CALIBRATION_MS)
  const startFrames = frames(startMs)
  const minSpeechFrames = frames(minSpeechMs)
  const endFrames = frames(endSilenceMs)

  let floor = SILENT_DB
  let phase: Phase = { kind: 'calibrating', frames: 0 }

  function push(frame: Float32Array): VadEvent {
    const level = levelDb(frame)
    switch (phase.kind) {
      case 'calibrating': {
        floor = (floor * phase.frames + level) / (phase.frames + 1)
        phase = phase.frames + 1 < calibrationFrames ? { kind: 'calibrating', frames: phase.frames + 1 } : { kind: 'quiet', loudFrames: 0 }
        return 'none'
      }
      case 'quiet': {
        if (level >= floor + startDb) {
          const loudFrames = phase.loudFrames + 1
          if (loudFrames < startFrames) {
            phase = { kind: 'quiet', loudFrames }
            return 'none'
          }
          phase = { kind: 'speech', sinceOnset: loudFrames, quietFrames: 0 }
          return 'speech_start'
        }
        floor += (level - floor) * FLOOR_ADAPT
        phase = { kind: 'quiet', loudFrames: 0 }
        return 'none'
      }
      case 'speech': {
        const sinceOnset = phase.sinceOnset + 1
        const quiet = level < floor + stopDb && sinceOnset > minSpeechFrames
        const quietFrames = quiet ? phase.quietFrames + 1 : 0
        if (quietFrames < endFrames) {
          phase = { kind: 'speech', sinceOnset, quietFrames }
          return 'none'
        }
        phase = { kind: 'quiet', loudFrames: 0 }
        return 'speech_end'
      }
    }
  }

  function reset() {
    floor = SILENT_DB
    phase = { kind: 'calibrating', frames: 0 }
  }

  return { push, reset, floorDb: () => floor }
}
