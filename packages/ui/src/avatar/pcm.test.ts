import { describe, expect, it } from 'vitest'
import { chunks, toPcm16 } from './pcm'

const samples = (pcm: Uint8Array) => Array.from({ length: pcm.length / 2 }, (_, i) => new DataView(pcm.buffer, pcm.byteOffset).getInt16(i * 2, true))

describe('toPcm16', () => {
  it('writes little-endian 16-bit samples across the full range', () => {
    expect(samples(toPcm16([new Float32Array([0, 1, -1, 0.5])]))).toEqual([0, 32767, -32768, 16383])
  })

  it('mixes stereo to mono and clips what is out of range', () => {
    expect(samples(toPcm16([new Float32Array([1, 2]), new Float32Array([0, 2])]))).toEqual([16383, 32767])
  })

  it('is empty for no audio', () => {
    expect(toPcm16([])).toHaveLength(0)
  })
})

describe('chunks', () => {
  it('splits into fixed-size pieces, the last one short', () => {
    expect(chunks(new Uint8Array(13), 5).map((c) => c.length)).toEqual([5, 5, 3])
  })
})
