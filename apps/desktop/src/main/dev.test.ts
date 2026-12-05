import { describe, expect, it } from 'vitest'
import { devModes } from './dev'

const ALL_ON = { ALLEMNI_FAKE_AUDIO: '1', ALLEMNI_PHONE_LOCAL: '1', ALLEMNI_USER_DATA_DIR: '/tmp/e2e.userdata', ALLEMNI_FAKE_YTDLP_RELEASE: '/tmp/release' }

describe('devModes', () => {
  it('a packaged app ignores every switch, so its phone cookie is always Secure', () => {
    expect(devModes(true, ALL_ON)).toEqual({ fakeAudio: false, phoneLocal: false, secureCookie: true, userDataDir: null, ytDlpRelease: null })
  })

  it('a dev build turns on what the environment asks for', () => {
    expect(devModes(false, ALL_ON)).toEqual({
      fakeAudio: true,
      phoneLocal: true,
      secureCookie: false,
      userDataDir: '/tmp/e2e.userdata',
      ytDlpRelease: '/tmp/release',
    })
  })

  it('off unless set to exactly 1', () => {
    expect(devModes(false, {})).toEqual({ fakeAudio: false, phoneLocal: false, secureCookie: true, userDataDir: null, ytDlpRelease: null })
    expect(devModes(false, { ALLEMNI_FAKE_AUDIO: 'true', ALLEMNI_PHONE_LOCAL: '0' })).toEqual({
      fakeAudio: false,
      phoneLocal: false,
      secureCookie: true,
      userDataDir: null,
      ytDlpRelease: null,
    })
  })
})
