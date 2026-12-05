export type Cue = { startMs: number; endMs: number; text: string }

const TIMING = /^((?:\d+:)?\d{2}:\d{2}\.\d{3})\s+-->\s+((?:\d+:)?\d{2}:\d{2}\.\d{3})/u
const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': ' ', '&quot;': '"', '&#39;': "'" }
const SENTENCE_END = /[.!?…؟]["'”’»)]*$/u

/**
 * WebVTT cues as plain text lines. YouTube auto-captions repeat the previous line above
 * each new one (and add 10 ms cues holding only the old line), so a line already shown
 * by the previous cue is dropped and each spoken line comes out once, with its own timing.
 */
export function parseVtt(vtt: string): Cue[] {
  const cues: Cue[] = []
  let previous: string[] = []
  for (const block of vtt.replace(/\r\n?/gu, '\n').split(/\n{2,}/u)) {
    const lines = block.split('\n')
    const at = lines.findIndex((l) => TIMING.test(l))
    const [, start = '', end = ''] = TIMING.exec(lines[at] ?? '') ?? []
    if (!start) continue
    const shown = lines
      .slice(at + 1)
      .map(cleanLine)
      .filter(Boolean)
    const fresh = shown.filter((l) => !previous.includes(l))
    previous = shown
    if (fresh.length > 0) cues.push({ startMs: toMs(start), endMs: toMs(end), text: fresh.join(' ') })
  }
  return cues
}

/** Joins consecutive cues into clips of at most `maxMs`, cut after a sentence end when one is in reach. */
export function mergeCues(cues: Cue[], maxMs = 12_000): Cue[] {
  const out: Cue[] = []
  let group: Cue[] = []
  const flush = (upTo: number) => {
    const taken = group.slice(0, upTo)
    const [first] = taken
    const last = taken.at(-1)
    if (first && last) out.push({ startMs: first.startMs, endMs: last.endMs, text: taken.map((c) => c.text).join(' ') })
    group = group.slice(upTo)
  }
  for (const cue of cues) {
    while (group[0] && cue.endMs - group[0].startMs > maxMs) {
      const afterSentence = group.map((c) => SENTENCE_END.test(c.text)).lastIndexOf(true) + 1
      flush(afterSentence || group.length)
    }
    group.push(cue)
  }
  flush(group.length)
  return out
}

function cleanLine(line: string): string {
  return line
    .replace(/<[^>]*>/gu, '')
    .replace(/&(?:amp|lt|gt|nbsp|quot|#39);/gu, (e) => ENTITIES[e] ?? e)
    .replace(/\s+/gu, ' ')
    .trim()
}

function toMs(stamp: string): number {
  return Math.round(stamp.split(':').reduce((total, part) => total * 60 + Number(part), 0) * 1000)
}
