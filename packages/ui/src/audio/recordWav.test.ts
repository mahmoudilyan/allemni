import { describe, expect, test } from 'vitest'
import { encodeWav, STT_SAMPLE_RATE } from './recordWav'

function sine(hz: number, rate: number, seconds: number): Float32Array {
  return Float32Array.from({ length: rate * seconds }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / rate))
}

const ascii = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))

describe('encodeWav', () => {
  test('a 48 kHz sine becomes a 16 kHz mono PCM16 WAV with a correct header and length', () => {
    const wav = encodeWav(sine(440, 48_000, 1), 48_000)
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
    const dataBytes = STT_SAMPLE_RATE * 2

    expect(STT_SAMPLE_RATE).toBe(16_000)
    expect(wav.byteLength).toBe(44 + dataBytes)
    expect(ascii(wav, 0)).toBe('RIFF')
    expect(view.getUint32(4, true)).toBe(36 + dataBytes)
    expect(ascii(wav, 8)).toBe('WAVE')
    expect(ascii(wav, 12)).toBe('fmt ')
    expect(view.getUint32(16, true)).toBe(16)
    expect(view.getUint16(20, true)).toBe(1)
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(16_000)
    expect(view.getUint32(28, true)).toBe(32_000)
    expect(view.getUint16(32, true)).toBe(2)
    expect(view.getUint16(34, true)).toBe(16)
    expect(ascii(wav, 36)).toBe('data')
    expect(view.getUint32(40, true)).toBe(dataBytes)
  })

  test('resampling keeps the waveform', () => {
    const wav = encodeWav(sine(440, 48_000, 1), 48_000)
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
    for (const n of [1, 17, 1234, 15_000]) {
      const expected = 0.5 * Math.sin((2 * Math.PI * 440 * n) / 16_000) * 32_767
      expect(Math.abs(view.getInt16(44 + n * 2, true) - expected)).toBeLessThan(40)
    }
  })

  test('clips out-of-range samples instead of wrapping', () => {
    const wav = encodeWav(Float32Array.from([2, -2]), 16_000)
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
    expect(view.getInt16(44, true)).toBe(32_767)
    expect(view.getInt16(46, true)).toBe(-32_768)
  })
})
