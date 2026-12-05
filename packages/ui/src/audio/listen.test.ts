import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { listen } from './recordWav'
import type { VadEvent } from './vad'

vi.mock('./wav-worklet?worker&url', () => ({ default: 'wav-worklet.js' }))

const RATE = 16_000
const FRAME = (RATE * 20) / 1000

// The worklet's side of the port: one message per 20 ms frame, as the real processor posts.
class FakeNode {
  static last: FakeNode
  port = { onmessage: null as ((event: MessageEvent) => void) | null }
  options: AudioWorkletNodeOptions
  constructor(_context: unknown, readonly name: string, options: AudioWorkletNodeOptions) {
    this.options = options
    FakeNode.last = this
  }
  connect() {
    return { connect() {} }
  }
  disconnect() {}
  emit(index: number, event: VadEvent = 'none') {
    // Every sample of frame n carries n, so the WAV shows exactly which frames it kept.
    const samples = new Float32Array(FRAME).fill(index / 1000)
    this.port.onmessage?.({ data: { samples, event } } as MessageEvent)
  }
}

const track = { stop: vi.fn() }
const close = vi.fn(async () => undefined)
const getUserMedia = vi.fn<(constraints: MediaStreamConstraints) => Promise<{ getTracks(): unknown[] }>>(async () => ({ getTracks: () => [track] }))

beforeEach(() => {
  vi.stubGlobal('AudioWorkletNode', FakeNode)
  vi.stubGlobal(
    'AudioContext',
    class {
      sampleRate = RATE
      destination = {}
      audioWorklet = { addModule: async () => undefined }
      createMediaStreamSource() {
        return { connect: (node: FakeNode) => node, disconnect() {} }
      }
      close = close
    },
  )
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

/** The frame index each 20 ms of the 16 kHz PCM16 WAV came from. */
function frameIndexes(wav: Uint8Array): number[] {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
  const count = (wav.byteLength - 44) / 2 / FRAME
  return Array.from({ length: count }, (_, n) => Math.round((view.getInt16(44 + n * FRAME * 2, true) / 32_767) * 1000))
}

const opened = async () => {
  await vi.waitFor(() => expect(FakeNode.last?.port.onmessage).toBeTypeOf('function'))
  return FakeNode.last
}

describe('listen', () => {
  test('resolves the utterance with 200 ms of pre-roll before its onset, then closes the microphone', async () => {
    const onStart = vi.fn()
    const result = listen({ endSilenceMs: 1000, onStart, signal: new AbortController().signal })
    const node = await opened()

    // Frames 0-39 are quiet; the onset is frame 40 and the VAD confirms it 200 ms (10 frames) later.
    for (let n = 0; n < 49; n++) node.emit(n)
    expect(onStart).not.toHaveBeenCalled()
    node.emit(49, 'speech_start')
    expect(onStart).toHaveBeenCalledOnce()
    for (let n = 50; n < 79; n++) node.emit(n)
    node.emit(79, 'speech_end')

    const wav = await result
    if (!wav) throw new Error('no utterance')
    expect(frameIndexes(wav)).toEqual(Array.from({ length: 80 - 30 }, (_, n) => 30 + n))
    expect(track.stop).toHaveBeenCalled()
    expect(close).toHaveBeenCalled()
  })

  test('opens the microphone with echo cancellation, noise suppression and auto gain, and hands the VAD the pause', async () => {
    const controller = new AbortController()
    const result = listen({ endSilenceMs: 1500, signal: controller.signal })
    const node = await opened()
    expect(getUserMedia.mock.calls[0]?.[0].audio).toMatchObject({ echoCancellation: true, noiseSuppression: true, autoGainControl: true })
    expect(node.options.processorOptions).toMatchObject({ endSilenceMs: 1500 })
    controller.abort()
    await result
  })

  test('resolves null when aborted before any speech, and releases the microphone', async () => {
    const controller = new AbortController()
    const result = listen({ endSilenceMs: 1000, signal: controller.signal })
    const node = await opened()
    for (let n = 0; n < 30; n++) node.emit(n)
    controller.abort()
    await expect(result).resolves.toBeNull()
    expect(track.stop).toHaveBeenCalled()
    expect(close).toHaveBeenCalled()
  })

  test('an already-aborted signal never opens the microphone', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(listen({ endSilenceMs: 1000, signal: controller.signal })).resolves.toBeNull()
    expect(getUserMedia).not.toHaveBeenCalled()
  })

  test('cuts the utterance at maxSeconds', async () => {
    const result = listen({ endSilenceMs: 1000, maxSeconds: 1, signal: new AbortController().signal })
    const node = await opened()
    node.emit(0, 'speech_start')
    for (let n = 1; n < 200; n++) node.emit(n)
    const wav = await result
    expect(wav?.byteLength).toBe(44 + RATE * 2)
  })
})
