#!/usr/bin/env node
// Stands in for yt-dlp under ALLEMNI_FAKE_SOURCES=1 and in tests. It reads the same arguments,
// writes index.tsv rows and <id>.<lang>.vtt files from the yt/ fixtures, and never touches the network.
// The channel in the url picks the scenario:
//   @partial  3 listed, 2 with captions, exits 1 (some videos private or removed)
//   @broken   nothing written, exits 1
//   @auto     1 video with automatic captions only
//   @lesson   1 video whose captions say the first lesson's words (çay, cami), for the e2e lesson
//   /channel/ the same, so the suggested channels (named by channel id) give the e2e lesson a clip
//   anything else: 3 listed, 2 with captions, exits 0
import { copyFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import process from 'node:process'

const args = process.argv.slice(2)
const after = (flag) => args[args.indexOf(flag) + 1]
const url = args.at(-1) ?? ''
const dir = dirname(after('-o'))
const index = args[args.indexOf('--print-to-file') + 2]
const lang = after('--sub-langs')
const autoSubs = args.includes('--write-auto-subs')
const fixtures = join(import.meta.dirname, 'yt')

const CHANNEL = [
  { id: 'evdeKimse01', title: 'Evde kimse yok', manual: 'manual-1.vtt' },
  { id: 'otobusGec02', title: 'Otobüs geç geldi', manual: 'manual-2.vtt' },
  { id: 'noCaption03', title: 'Altyazısız video' },
]
const AUTO = [{ id: 'autoOnly004', title: 'Bugün kimse gelmedi', auto: 'auto-1.vtt' }]
const LESSON = [{ id: 'cayCami0005', title: 'Çay ve cami', manual: 'lesson-1.vtt' }]

const SCENARIOS = ['broken', 'partial', 'auto', 'lesson']
const scenario = SCENARIOS.find((name) => url.includes(`@${name}`)) ?? (url.includes('/channel/') ? 'lesson' : 'ok')
if (scenario === 'broken') {
  process.stderr.write('ERROR: [youtube] This channel does not exist.\n')
  process.exit(1)
}

const videos = scenario === 'auto' ? AUTO : scenario === 'lesson' ? LESSON : CHANNEL
writeFileSync(index, videos.map((v) => `${v.id}\t${v.title}\t${v.manual ? 'vtt' : ''}\n`).join(''))
for (const v of videos) {
  const file = v.manual ?? (autoSubs ? v.auto : undefined)
  if (file) copyFileSync(join(fixtures, file), join(dir, `${v.id}.${lang}.vtt`))
}
process.exit(scenario === 'partial' ? 1 : 0)
