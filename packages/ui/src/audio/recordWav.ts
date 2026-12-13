import { VAD_FRAME_MS, VAD_START_MS, type VadFrame, type VadOptions } from './vad'

/** whisper.cpp reads 16 kHz mono PCM16; resampling here keeps ffmpeg out of main. */
export const STT_SAMPLE_RATE = 16_000

export type RecordOptions = {
  maxSeconds?: number
  /** Called once when the recording reaches maxSeconds; later audio is dropped until stop(). */
  onLimit?(): void
}

export type Recorder = { stop(): Promise<Uint8Array<ArrayBuffer>> }

export async function recordWav({ maxSeconds = 30, onLimit }: RecordOptions = {}): Promise<Recorder> {
  const frames: Float32Array[] = []
  let length = 0
  const capture = await openCapture('wav-capture', { channelCount: 1, echoCancellation: true }, undefined, (sampleRate) => {
    const limit = maxSeconds * sampleRate
    return (frame: Float32Array) => {
      if (length >= limit) return
      const kept = frame.subarray(0, limit - length)
      frames.push(kept)
      length += kept.length
      if (length >= limit) onLimit?.()
    }
  })

  let result: Promise<Uint8Array<ArrayBuffer>> | null = null
  return {
    stop() {
      result ??= (async () => {
        await capture.release()
        return encodeWav(join(frames, length), capture.sampleRate)
      })()
      return result
    },
  }
}

export type ListenOptions = {
  /** The pause that ends the turn; Settings → Voice "Pause between turns". */
  endSilenceMs: number
  maxSeconds?: number
  /** Called once when the VAD hears speech begin. */
  onStart?(): void
  /** A stricter detector, for listening over the app's own voice. */
  vad?: Pick<VadOptions, 'startDb' | 'startMs'>
  signal: AbortSignal
}

const PRE_ROLL_MS = 200

/**
 * Hands-free: opens the microphone and resolves with the WAV of the first utterance the VAD hears, or null when
 * aborted before it ends. Until speech starts only the ring of recent frames is kept, so silence is never recorded.
 */
export async function listen({ endSilenceMs, maxSeconds = 30, onStart, vad, signal }: ListenOptions): Promise<Uint8Array<ArrayBuffer> | null> {
  if (signal.aborted) return null
  // The VAD confirms speech startMs after its onset, so the ring holds those frames plus the pre-roll before them.
  const ringFrames = Math.ceil(((vad?.startMs ?? VAD_START_MS) + PRE_ROLL_MS) / VAD_FRAME_MS)
  let settle!: (wav: Uint8Array<ArrayBuffer> | null) => void
  const settled = new Promise<Uint8Array<ArrayBuffer> | null>((resolve) => (settle = resolve))
  const frames: Float32Array[] = []
  let hearing = false
  let length = 0

  const capture = await openCapture(
    'vad-capture',
    { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    { endSilenceMs, ...vad },
    (sampleRate) => {
      const limit = maxSeconds * sampleRate
      return ({ samples, event }: VadFrame) => {
        if (!hearing) {
          frames.push(samples)
          if (frames.length > ringFrames) frames.shift()
          if (event !== 'speech_start') return
          hearing = true
          length = frames.reduce((sum, frame) => sum + frame.length, 0)
          onStart?.()
          return
        }
        const kept = samples.subarray(0, limit - length)
        frames.push(kept)
        length += kept.length
        if (event === 'speech_end' || length >= limit) settle(encodeWav(join(frames, length), sampleRate))
      }
    },
  )

  const abort = () => settle(null)
  signal.addEventListener('abort', abort, { once: true })
  if (signal.aborted) abort()
  try {
    return await settled
  } finally {
    signal.removeEventListener('abort', abort)
    await capture.release()
  }
}

type Capture = { sampleRate: number; release(): Promise<void> }

/** Opens the microphone into the named worklet processor; release() closes both, and no frame arrives after it. */
async function openCapture<Message>(
  processor: 'wav-capture' | 'vad-capture',
  audio: MediaTrackConstraints,
  processorOptions: object | undefined,
  receiver: (sampleRate: number) => (message: Message) => void,
): Promise<Capture> {
  const { default: workletUrl } = await import('./wav-worklet?worker&url')
  const stream = await navigator.mediaDevices.getUserMedia({ audio })
  const context = new AudioContext()
  const closeAll = () => {
    stream.getTracks().forEach((track) => track.stop())
    return context.close()
  }

  let node: AudioWorkletNode
  try {
    await context.audioWorklet.addModule(workletUrl)
    node = new AudioWorkletNode(context, processor, { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, processorOptions })
  } catch (error) {
    await closeAll()
    throw error
  }

  const onMessage = receiver(context.sampleRate)
  node.port.onmessage = (event: MessageEvent<Message>) => onMessage(event.data)
  const source = context.createMediaStreamSource(stream)
  // The node writes silence; reaching the destination keeps it pulled in every engine.
  source.connect(node).connect(context.destination)

  return {
    sampleRate: context.sampleRate,
    release() {
      node.port.onmessage = null
      source.disconnect()
      return closeAll()
    },
  }
}

function join(frames: Float32Array[], length: number): Float32Array {
  const samples = new Float32Array(length)
  let at = 0
  for (const frame of frames) {
    samples.set(frame, at)
    at += frame.length
  }
  return samples
}

/** Resamples mono float samples to 16 kHz (linear interpolation) and wraps them as a PCM16 WAV. */
export function encodeWav(samples: Float32Array, inputRate: number): Uint8Array<ArrayBuffer> {
  const step = inputRate / STT_SAMPLE_RATE
  const count = Math.floor(samples.length / step)
  const bytes = new Uint8Array(44 + count * 2)
  const view = new DataView(bytes.buffer)
  const ascii = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))

  ascii(0, 'RIFF')
  view.setUint32(4, 36 + count * 2, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, STT_SAMPLE_RATE, true)
  view.setUint32(28, STT_SAMPLE_RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, count * 2, true)

  for (let n = 0; n < count; n++) {
    const position = n * step
    const i = Math.floor(position)
    const a = samples[i] ?? 0
    const b = samples[i + 1] ?? a
    const s = Math.max(-1, Math.min(1, a + (b - a) * (position - i)))
    view.setInt16(44 + n * 2, Math.round(s < 0 ? s * 32_768 : s * 32_767), true)
  }
  return bytes
}
