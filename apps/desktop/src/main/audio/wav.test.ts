import { describe, expect, it } from 'vitest'
import { parseWav } from './wav'

function makeWav(o: { sampleRate?: number; channels?: number; bits?: number; seconds?: number } = {}): Uint8Array {
  const { sampleRate = 16000, channels = 1, bits = 16, seconds = 1 } = o
  const dataBytes = Math.round(sampleRate * seconds) * channels * (bits / 8)
  const buf = new Uint8Array(44 + dataBytes)
  const v = new DataView(buf.buffer)
  const ascii = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  ascii(0, 'RIFF')
  v.setUint32(4, 36 + dataBytes, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, channels, true)
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * channels * (bits / 8), true)
  v.setUint16(32, channels * (bits / 8), true)
  v.setUint16(34, bits, true)
  ascii(36, 'data')
  v.setUint32(40, dataBytes, true)
  return buf
}

describe('parseWav', () => {
  it('accepts 16 kHz mono 16-bit PCM', () => {
    expect(parseWav(makeWav({ seconds: 2 }))).toEqual({ sampleRate: 16000, channels: 1, bitsPerSample: 16, seconds: 2 })
  })

  it('accepts exactly 30 seconds', () => {
    expect(parseWav(makeWav({ seconds: 30 }))?.seconds).toBe(30)
  })

  it.each([
    ['44.1 kHz', makeWav({ sampleRate: 44100 })],
    ['stereo', makeWav({ channels: 2 })],
    ['8-bit', makeWav({ bits: 8 })],
    ['31 seconds', makeWav({ seconds: 31 })],
    ['no samples', makeWav({ seconds: 0 })],
    ['a truncated data chunk', makeWav({ seconds: 1 }).slice(0, 1000)],
    ['random bytes', Uint8Array.from({ length: 2000 }, (_, i) => (i * 37 + 11) % 256)],
    ['an empty buffer', new Uint8Array()],
  ])('rejects %s', (_, wav) => {
    expect(parseWav(wav)).toBeNull()
  })
})
