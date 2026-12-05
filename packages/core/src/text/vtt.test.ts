import { describe, expect, it } from 'vitest'
import { mergeCues, parseVtt } from './vtt'

// Shape of a YouTube auto-caption track: each cue repeats the previous line above the new one,
// with word-timing tags, and a 10 ms cue in between that only holds the old line.
const AUTO = `WEBVTT
Kind: captions
Language: tr

00:00:00.320 --> 00:00:02.869 align:start position:0%
 
merhaba<00:00:00.640><c> arkadaşlar</c><00:00:01.120><c> bugün</c>

00:00:02.869 --> 00:00:02.879 align:start position:0%
merhaba arkadaşlar bugün
 

00:00:02.879 --> 00:00:05.120 align:start position:0%
merhaba arkadaşlar bugün
İstanbul'a<00:00:03.200><c> gidiyoruz</c>

00:00:05.120 --> 00:00:05.130 align:start position:0%
İstanbul'a gidiyoruz
 

00:00:05.130 --> 00:00:07.500 align:start position:0%
İstanbul'a gidiyoruz
hava<00:00:05.600><c> çok</c><00:00:06.000><c> güzel</c>
`

describe('parseVtt', () => {
  it('auto-captions: each spoken line once, with its own timing', () => {
    expect(parseVtt(AUTO)).toEqual([
      { startMs: 320, endMs: 2869, text: 'merhaba arkadaşlar bugün' },
      { startMs: 2879, endMs: 5120, text: "İstanbul'a gidiyoruz" },
      { startMs: 5130, endMs: 7500, text: 'hava çok güzel' },
    ])
  })

  it('plain captions: cue ids, mm:ss timings, multi-line cues, entities and tags', () => {
    const vtt = `WEBVTT

NOTE made by hand

1
00:01.000 --> 00:03.500
<v Ali>Nasılsın?</v>

2
01:00:04.000 --> 01:00:06.250
İyiyim &amp; sen?
Ben de iyiyim.
`
    expect(parseVtt(vtt)).toEqual([
      { startMs: 1000, endMs: 3500, text: 'Nasılsın?' },
      { startMs: 3_604_000, endMs: 3_606_250, text: 'İyiyim & sen? Ben de iyiyim.' },
    ])
  })

  it('handles CRLF line endings', () => {
    expect(parseVtt('WEBVTT\r\n\r\n00:00:01.000 --> 00:00:02.000\r\nSelam\r\n')).toEqual([
      { startMs: 1000, endMs: 2000, text: 'Selam' },
    ])
  })
})

describe('mergeCues', () => {
  const cue = (s: number, e: number, text: string) => ({ startMs: s * 1000, endMs: e * 1000, text })

  it('groups consecutive cues into windows of at most 12 s', () => {
    const cues = Array.from({ length: 10 }, (_, i) => cue(i * 3, i * 3 + 3, `söz ${i}`))
    const merged = mergeCues(cues)
    for (const m of merged) expect(m.endMs - m.startMs).toBeLessThanOrEqual(12_000)
    expect(merged.map((m) => m.text).join(' ')).toBe(cues.map((c) => c.text).join(' '))
    expect(merged[0]).toEqual({ startMs: 0, endMs: 12_000, text: 'söz 0 söz 1 söz 2 söz 3' })
  })

  it('ends a window at a sentence end where possible', () => {
    const cues = [cue(0, 3, 'Bugün'), cue(3, 6, 'hava güzel.'), cue(6, 9, 'Yarın'), cue(9, 12, 'yağmur'), cue(12, 15, 'yağacak.')]
    expect(mergeCues(cues)).toEqual([
      { startMs: 0, endMs: 6000, text: 'Bugün hava güzel.' },
      { startMs: 6000, endMs: 15_000, text: 'Yarın yağmur yağacak.' },
    ])
  })

  it('a single cue longer than the window stands alone', () => {
    expect(mergeCues([cue(0, 20, 'uzun.'), cue(20, 22, 'kısa.')], 12_000)).toEqual([
      cue(0, 20, 'uzun.'),
      cue(20, 22, 'kısa.'),
    ])
  })
})
