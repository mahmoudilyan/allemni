import { createVad, VAD_FRAME_MS, type Vad, type VadFrame, type VadOptions } from './vad'

// Runs in the AudioWorkletGlobalScope, whose globals the DOM lib doesn't declare.
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: new (options: AudioWorkletNodeOptions) => AudioWorkletProcessor): void
declare const sampleRate: number

class WavCapture extends AudioWorkletProcessor {
  process(inputs: Float32Array[][]): boolean {
    const channel = inputs[0]?.[0]
    if (channel) this.port.postMessage(channel)
    return true
  }
}

/** Gathers the 128-sample render blocks into VAD frames and posts each with the VAD's verdict. */
class VadCapture extends AudioWorkletProcessor {
  private readonly vad: Vad
  // Kept apart from the frame: posting transfers the frame's buffer, which leaves the sent array with length 0.
  private readonly frameLength = Math.round((sampleRate * VAD_FRAME_MS) / 1000)
  private frame = new Float32Array(this.frameLength)
  private filled = 0

  constructor(options: AudioWorkletNodeOptions) {
    super()
    const { endSilenceMs, startDb, startMs } = options.processorOptions as Pick<VadOptions, 'endSilenceMs' | 'startDb' | 'startMs'>
    this.vad = createVad({ endSilenceMs, startDb, startMs })
  }

  process(inputs: Float32Array[][]): boolean {
    const channel = inputs[0]?.[0]
    if (!channel) return true
    for (let at = 0; at < channel.length; ) {
      const take = Math.min(channel.length - at, this.frame.length - this.filled)
      this.frame.set(channel.subarray(at, at + take), this.filled)
      this.filled += take
      at += take
      if (this.filled < this.frame.length) continue
      const message: VadFrame = { samples: this.frame, event: this.vad.push(this.frame) }
      this.port.postMessage(message, [this.frame.buffer])
      this.frame = new Float32Array(this.frameLength)
      this.filled = 0
    }
    return true
  }
}

registerProcessor('wav-capture', WavCapture)
registerProcessor('vad-capture', VadCapture)
