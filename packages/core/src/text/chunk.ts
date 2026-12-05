const SENTENCE = /[^.!?…؟]+(?:[.!?…؟]+["'”’»)\]]*|$)/gu

/**
 * Splits text into passages of about `target` characters, cut at sentence ends.
 * Each passage after the first opens with the last words (under `overlap` characters)
 * of the one before, so a phrase that straddles a cut is still found whole.
 */
export function chunkText(text: string, opts: { target?: number; overlap?: number } = {}): string[] {
  const { target = 800, overlap = 120 } = opts
  const pieces = (text.match(SENTENCE) ?? [])
    .map((s) => s.replace(/\s+/gu, ' ').trim())
    .filter(Boolean)
    .flatMap((s) => (s.length > target ? wordGroups(s, target) : [s]))

  const bodies: string[] = []
  let body = ''
  for (const piece of pieces) {
    if (body && body.length + 1 + piece.length > target) {
      bodies.push(body)
      body = piece
    } else {
      body = body ? `${body} ${piece}` : piece
    }
  }
  if (body) bodies.push(body)

  return bodies.map((b, i) => {
    const tail = tailWords(bodies[i - 1] ?? '', overlap)
    return tail ? `${tail} ${b}` : b
  })
}

function wordGroups(sentence: string, target: number): string[] {
  const groups: string[] = []
  let group = ''
  for (const word of sentence.split(' ')) {
    if (group && group.length + 1 + word.length > target) {
      groups.push(group)
      group = word
    } else {
      group = group ? `${group} ${word}` : word
    }
  }
  if (group) groups.push(group)
  return groups
}

function tailWords(s: string, overlap: number): string {
  if (!s || overlap <= 1) return ''
  const from = s.length - (overlap - 1)
  if (from <= 0) return s
  const space = s.indexOf(' ', from - 1)
  return space === -1 ? '' : s.slice(space + 1)
}
