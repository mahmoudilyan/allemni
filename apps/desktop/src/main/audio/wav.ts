export interface WavInfo {
  sampleRate: number
  channels: number
  bitsPerSample: number
  seconds: number
}

const MAX_SECONDS = 30

/**
 * Reads a RIFF/WAVE header and accepts only what the recorder produces and whisper expects:
 * PCM 16-bit, 16 kHz, mono, 1 sample to 30 s. Anything else is null.
 */
export function parseWav(bytes: Uint8Array): WavInfo | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
  if (bytes.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null

  let fmt: { format: number; channels: number; sampleRate: number; bitsPerSample: number } | null = null
  for (let at = 12; at + 8 <= bytes.length; ) {
    const id = tag(at)
    const size = v.getUint32(at + 4, true)
    const body = at + 8
    if (body + size > bytes.length) return null
    if (id === 'fmt ' && size >= 16) {
      fmt = { format: v.getUint16(body, true), channels: v.getUint16(body + 2, true), sampleRate: v.getUint32(body + 4, true), bitsPerSample: v.getUint16(body + 14, true) }
    }
    if (id === 'data') {
      if (!fmt || fmt.format !== 1 || fmt.bitsPerSample !== 16 || fmt.sampleRate !== 16000 || fmt.channels !== 1) return null
      const seconds = size / (fmt.sampleRate * fmt.channels * (fmt.bitsPerSample / 8))
      if (seconds <= 0 || seconds > MAX_SECONDS) return null
      return { sampleRate: fmt.sampleRate, channels: fmt.channels, bitsPerSample: fmt.bitsPerSample, seconds }
    }
    at = body + size + (size % 2)
  }
  return null
}
