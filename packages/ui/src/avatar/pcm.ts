/** Simli takes 16 kHz mono PCM16. */
export const AVATAR_SAMPLE_RATE = 16_000
/** 3000 samples (187.5 ms) a message, the chunk size Simli's guide advises. */
export const CHUNK_BYTES = 6000

/** Mixes the channels down and writes little-endian 16-bit samples, clipped to range. */
export function toPcm16(channels: readonly Float32Array[]): Uint8Array {
  const length = channels[0]?.length ?? 0
  const out = new DataView(new ArrayBuffer(length * 2))
  for (let i = 0; i < length; i++) {
    let sum = 0
    for (const channel of channels) sum += channel[i] ?? 0
    const sample = Math.max(-1, Math.min(1, sum / channels.length))
    out.setInt16(i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
  }
  return new Uint8Array(out.buffer)
}

export function chunks(pcm: Uint8Array, size = CHUNK_BYTES): Uint8Array[] {
  const out: Uint8Array[] = []
  for (let at = 0; at < pcm.length; at += size) out.push(pcm.subarray(at, at + size))
  return out
}

/** A clip's bytes as Simli's PCM: decoding into a 16 kHz context resamples it on the way. */
export async function decodeToPcm16(bytes: ArrayBuffer): Promise<Uint8Array> {
  const context = new OfflineAudioContext(1, 1, AVATAR_SAMPLE_RATE)
  const decoded = await context.decodeAudioData(bytes)
  return toPcm16(Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i)))
}
