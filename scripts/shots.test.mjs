import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contactSheet, MAKE_GURU, parseArgs, REF_C_SCREENS, REF_SCREENS, refPrototype, SCREENS, shotFile } from './shots.mjs'

test('no arguments: every screen, after a build', () => {
  assert.deepEqual(parseArgs([]), { screens: SCREENS, build: true })
})

test('--only keeps the named screens in harness order', () => {
  assert.deepEqual(parseArgs(['--only=roadmap,today']).screens, ['today', 'roadmap'])
  assert.deepEqual(parseArgs(['--only', 'new-plan-2']).screens, ['new-plan-2'])
})

test('an unknown screen or flag fails before anything runs', () => {
  assert.throws(() => parseArgs(['--only=today,home']), /Unknown screen: home/)
  assert.throws(() => parseArgs(['--fast']), /Unknown argument: --fast/)
})

test('--no-build reuses the last build', () => {
  assert.equal(parseArgs(['--no-build']).build, false)
})

test('the prototype has references for its own screens only', () => {
  for (const screen of REF_SCREENS) assert.ok(SCREENS.includes(screen), screen)
  assert.ok(!REF_SCREENS.includes('settings'))
})

test('Plan 20: the New plan window’s five steps, the draft writing and ready, the Today card and the ladder, beside prototype C', () => {
  const at = SCREENS.indexOf('new-plan-1')
  assert.deepEqual(SCREENS.slice(at, at + 7), ['new-plan-1', 'new-plan-2', 'new-plan-topic', 'new-plan-about', 'new-plan-3', 'new-plan-draft-writing', 'new-plan-draft'])
  for (const gone of ['new-plan-4', 'new-plan-5']) assert.ok(!SCREENS.includes(gone), gone)
  assert.ok(SCREENS.includes('today-draft'))
  assert.ok(SCREENS.includes('plan-ladder'))
  for (const screen of ['new-plan-1', 'new-plan-2', 'new-plan-topic', 'new-plan-3', 'new-plan-draft-writing', 'new-plan-draft', 'plan-ladder']) assert.equal(refPrototype(screen), 'c', screen)
  assert.equal(refPrototype('new-plan-about'), null)
  assert.ok(!REF_SCREENS.some((s) => s.startsWith('new-plan')))
})

test('the contact sheet puts each app shot beside its reference and shows why a shot is missing', () => {
  const html = contactSheet({
    screens: ['today', 'settings'],
    files: new Set([shotFile('today', 'en', 'desktop'), `ref/${shotFile('today', 'en', 'desktop')}`]),
    skipped: [{ screen: 'settings', locale: 'ar', viewport: 'phone', reason: 'no <Settings> nav item' }],
  })
  assert.match(html, /<img src="today\.en\.desktop\.png"/)
  assert.match(html, /<img src="ref\/today\.en\.desktop\.png"/)
  assert.match(html, /no &lt;Settings&gt; nav item/)
  assert.equal(html.match(/<tr data-shot=/g)?.length, 8)
})

test('the Google voice picker has its own screen, after Settings → Voice', () => {
  assert.equal(SCREENS.indexOf('settings-voice-google'), SCREENS.indexOf('settings-voice') + 1)
  assert.deepEqual(parseArgs(['--only=settings-voice,settings-voice-google']).screens, ['settings-voice', 'settings-voice-google'])
})

test('the Gurus screens: gallery, profile, its knows tab and the six builder steps, in order', () => {
  assert.equal(MAKE_GURU.length, 6)
  const at = SCREENS.indexOf('gurus')
  assert.deepEqual(SCREENS.slice(at, at + 9), ['gurus', 'guru', 'guru-knows', ...MAKE_GURU])
  assert.deepEqual(parseArgs(['--only=make-guru-6,gurus']).screens, ['gurus', 'make-guru-6'])
})

test('prototype C references the Gurus screens and wins over prototype A for the plan page', () => {
  for (const screen of REF_C_SCREENS) assert.ok(SCREENS.includes(screen), screen)
  assert.equal(refPrototype('roadmap'), 'c')
  assert.equal(refPrototype('make-guru-3'), 'c')
  assert.equal(refPrototype('learning'), 'a')
  assert.equal(refPrototype('settings'), null)
  const html = contactSheet({ screens: ['guru'], files: new Set([`ref/${shotFile('guru', 'ar', 'phone')}`]), skipped: [] })
  assert.match(html, /<img src="ref\/guru\.ar\.phone\.png"/)
})

test('Plan 14: today is shot beside prototype C, and today-none (no plan on today) has no reference', () => {
  assert.ok(REF_C_SCREENS.includes('today'))
  assert.ok(!REF_SCREENS.includes('today'))
  assert.equal(refPrototype('today'), 'c')
  assert.ok(SCREENS.includes('today-none'))
  assert.equal(SCREENS.indexOf('today-none'), SCREENS.indexOf('today') + 1)
  assert.equal(refPrototype('today-none'), null)
})
