import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import seed from '../../seed/tr-cefr.v1.json'
import { canSpeak, speakableText } from './speakable'

const FIXTURE = new URL('./speakable.fixture.json', import.meta.url)
const UNSPEAKABLE = /[→/…()[\]—=\p{Script=Arabic}]/u

/** Seed targets a voice would misread: arrows, slashes, placeholders, brackets, dashes, Arabic, bare suffixes. */
function seedTargetsWithSymbols(): string[] {
  const marked = /[→/…()[\]—=\p{Script=Arabic}]|\.\.\.| - |(?:^|\s)-/u
  const targets = seed.nodes.flatMap((node) => [...node.examples, ...node.items].map((entry) => entry.target))
  return [...new Set(targets.filter((target) => marked.test(target)))]
}

describe('speakableText', () => {
  it.each([
    ['ev → evler', 'ev. evler'],
    ['Nasılsın? / Nasılsınız?', 'Nasılsın? Nasılsınız?'],
    ['kitap (كتاب)', 'kitap'],
    ['… nerede?', 'nerede?'],
    ["…'da oturuyorum.", 'oturuyorum.'],
    ['-lar / -ler', ''],
    ['Açık / Kapalı — İtiniz / Çekiniz', 'Açık. Kapalı. İtiniz. Çekiniz'],
    ['...-sAn iyi olur.', 'iyi olur.'],
    ['...çalışmıyor / bozuk.', 'çalışmıyor. bozuk.'],
    ['Bir yandan ..., öte yandan ...', 'Bir yandan, öte yandan'],
    ['- Yeni eve taşındım. - Hayırlı olsun!', 'Yeni eve taşındım. Hayırlı olsun!'],
    ['Gidiş-dönüş bilet ne kadar?', 'Gidiş-dönüş bilet ne kadar?'],
    ['Saat 10.00-20.00 arası açık.', 'Saat 10.00-20.00 arası açık.'],
  ])('%j → %j', (text, spoken) => {
    expect(speakableText(text)).toBe(spoken)
  })

  it('leaves plain Turkish alone', () => {
    expect(speakableText("Ali'nin evi büyük, değil mi?")).toBe("Ali'nin evi büyük, değil mi?")
  })

  it('the fixture lists every seed target that carries symbols or another script', async () => {
    await expect(`${JSON.stringify(seedTargetsWithSymbols(), null, 2)}\n`).toMatchFileSnapshot(FIXTURE.pathname)
  })

  it('no fixture target is spoken with a symbol, Arabic script or a bare suffix', async () => {
    const targets: string[] = JSON.parse(await readFile(FIXTURE, 'utf8'))
    const misread = targets
      .map((target) => ({ target, spoken: speakableText(target) }))
      .filter(({ spoken }) => UNSPEAKABLE.test(spoken) || spoken.split(/\s+/u).some((token) => token.startsWith('-')))
    expect(targets.length).toBeGreaterThan(200)
    expect(misread).toEqual([])
  })
})

describe('canSpeak', () => {
  it('is false only when no words are left to say', () => {
    expect(canSpeak('kitap (كتاب)')).toBe(true)
    expect(canSpeak('-lar / -ler')).toBe(false)
    expect(canSpeak('(كتاب) …')).toBe(false)
  })
})
