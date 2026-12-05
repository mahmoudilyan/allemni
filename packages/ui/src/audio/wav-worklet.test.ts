import { afterEach, expect, test, vi } from 'vitest'
import type { VadFrame } from './vad'

type Processor = { port: { postMessage(message: unknown, transfer?: Transferable[]): void }; process(inputs: Float32Array[][]): boolean }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

test('the VAD processor posts one full 20 ms frame per 20 ms of input, even though each post transfers its buffer', async () => {
  const processors = new Map<string, new (options: AudioWorkletNodeOptions) => Processor>()
  const posted: VadFrame[] = []
  vi.stubGlobal('sampleRate', 16_000)
  vi.stubGlobal('registerProcessor', (name: string, processor: new (options: AudioWorkletNodeOptions) => Processor) => processors.set(name, processor))
  vi.stubGlobal(
    'AudioWorkletProcessor',
    class {
      // A real port detaches every transferred buffer, as structuredClone does here.
      port = { postMessage: (message: VadFrame, transfer?: Transferable[]) => posted.push(structuredClone(message, { transfer })) }
    },
  )
  await import('./wav-worklet')
  const Vad = processors.get('vad-capture')
  if (!Vad) throw new Error('vad-capture was not registered')
  const node = new Vad({ processorOptions: { endSilenceMs: 1000 } })

  // 25 render blocks of 128 samples: 3,200 samples, which is ten 320-sample frames.
  for (let n = 0; n < 25; n++) node.process([[new Float32Array(128)]])
  expect(posted).toHaveLength(10)
  expect(posted.every((frame) => frame.samples.length === 320)).toBe(true)
})
