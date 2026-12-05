import { describe, expect, it } from 'vitest'
import { allowsClipRequest, allowsPermission, clipFrameHeaders, opensExternally, opensPlanSource, opensUpdateLink } from './security'

describe('opensUpdateLink', () => {
  it('opens Allemni’s release pages and downloads on github.com', () => {
    expect(opensUpdateLink('https://github.com/mahmoudilyan/allemni/releases/tag/v1.2.0')).toBe(true)
    expect(opensUpdateLink('https://github.com/mahmoudilyan/allemni/releases/download/v1.2.0/Allemni-arm64.dmg')).toBe(true)
  })

  it('refuses any other host, scheme, port, credentials, repository or page', () => {
    for (const url of [
      'http://github.com/mahmoudilyan/allemni/releases/tag/v1.2.0',
      'https://github.com.evil.example/mahmoudilyan/allemni/releases/tag/v1.2.0',
      'https://evil.example/mahmoudilyan/allemni/releases/tag/v1.2.0',
      'https://objects.githubusercontent.com/mahmoudilyan/allemni/releases/x.dmg',
      'https://api.github.com/repos/mahmoudilyan/allemni/releases/latest',
      'https://github.com:8443/mahmoudilyan/allemni/releases/tag/v1.2.0',
      'https://user:pass@github.com/mahmoudilyan/allemni/releases/tag/v1.2.0',
      'https://github.com/someone/else/releases/tag/v1.2.0',
      'https://github.com/mahmoudilyan/allemni-fork/releases/tag/v1.2.0',
      'https://github.com/mahmoudilyan/allemni/settings',
      'https://github.com/mahmoudilyan/allemni/releases/../../../other/repo',
      'javascript:alert(1)',
      'file:///Applications/Allemni.app',
      'not a url',
      `https://github.com/mahmoudilyan/allemni/releases/${'x'.repeat(500)}`,
    ]) {
      expect(opensUpdateLink(url), url).toBe(false)
    }
  })
})

describe('allowsPermission', () => {
  it('grants the microphone for push-to-talk', () => {
    expect(allowsPermission('media', ['audio'])).toBe(true)
  })

  it('never grants the camera, alone or with the microphone', () => {
    expect(allowsPermission('media', ['video'])).toBe(false)
    expect(allowsPermission('media', ['audio', 'video'])).toBe(false)
    expect(allowsPermission('media', [])).toBe(false)
  })

  it('denies every other permission', () => {
    for (const permission of ['geolocation', 'notifications', 'clipboard-read', 'openExternal', 'display-capture']) {
      expect(allowsPermission(permission, ['audio']), permission).toBe(false)
    }
  })
})

describe('clip frames', () => {
  const embed = 'https://www.youtube-nocookie.com/embed/abcDEF12345?start=3&end=6'

  it('lets the app open a youtube-nocookie frame, and only as a frame', () => {
    expect(allowsClipRequest(embed, 'subFrame', ['file://'])).toBe(true)
    expect(allowsClipRequest(embed, 'xhr', ['file://'])).toBe(false)
    expect(allowsClipRequest('https://www.youtube.com/embed/abcDEF12345', 'subFrame', ['file://'])).toBe(false)
    expect(allowsClipRequest('https://evil.example/', 'subFrame', ['file://'])).toBe(false)
  })

  it('lets the player inside that frame load what it needs, and nothing else reach the network', () => {
    expect(allowsClipRequest('https://i.ytimg.com/vi/x/hq.jpg', 'image', ['https://www.youtube-nocookie.com', 'file://'])).toBe(true)
    expect(allowsClipRequest('https://rr1.googlevideo.com/videoplayback', 'media', ['https://www.youtube-nocookie.com'])).toBe(true)
    expect(allowsClipRequest('https://i.ytimg.com/vi/x/hq.jpg', 'image', ['file://'])).toBe(false)
    expect(allowsClipRequest('https://evil.example/', 'xhr', [])).toBe(false)
  })

  it('gives a clip frame request with no Referer one, so YouTube does not refuse the embed', () => {
    expect(clipFrameHeaders(embed, 'subFrame', { Accept: '*/*' })).toEqual({ Accept: '*/*', Referer: 'https://mahmoudilyan.github.io/' })
    expect(clipFrameHeaders(embed, 'subFrame', { referer: 'http://localhost:5173/' })).toEqual({ referer: 'http://localhost:5173/' })
    expect(clipFrameHeaders('https://i.ytimg.com/x.jpg', 'image', {})).toEqual({})
  })
})

describe('opensExternally', () => {
  it('opens licence and source pages in the browser', () => {
    expect(opensExternally('https://tatoeba.org/sentences/show/4242')).toBe(true)
    expect(opensExternally('https://creativecommons.org/licenses/by/2.0/fr/')).toBe(true)
  })

  it('opens the ElevenLabs API key page in the browser', () => {
    expect(opensExternally('https://elevenlabs.io/app/settings/api-keys')).toBe(true)
  })

  it('opens the Google Cloud console for an API key and quotas in the browser', () => {
    expect(opensExternally('https://console.cloud.google.com/apis/credentials')).toBe(true)
    expect(opensExternally('https://cloud.google.com.evil.example/x')).toBe(false)
  })

  it('opens nothing else, and never a non-https url', () => {
    expect(opensExternally('http://tatoeba.org/sentences/show/4242')).toBe(false)
    expect(opensExternally('https://tatoeba.org.evil.example/')).toBe(false)
    expect(opensExternally('file:///etc/passwd')).toBe(false)
    expect(opensExternally('not a url')).toBe(false)
  })
})

describe('opensPlanSource', () => {
  it('opens an https source a plan stores, in the browser', async () => {
    const asked: string[] = []
    const isSource = async (url: string) => (asked.push(url), url === 'https://go.dev/ref/spec')
    expect(await opensPlanSource('https://go.dev/ref/spec', isSource)).toBe(true)
    expect(await opensPlanSource('https://go.dev/doc/', isSource)).toBe(false)
    expect(asked).toEqual(['https://go.dev/ref/spec', 'https://go.dev/doc/'])
  })

  it('never asks about, or opens, a non-https or overlong url', async () => {
    const isSource = async () => true
    for (const url of ['http://go.dev/ref/spec', 'javascript:alert(1)', 'file:///etc/passwd', 'allemni-audio://x', 'not a url', `https://go.dev/${'x'.repeat(500)}`]) {
      expect(await opensPlanSource(url, isSource), url).toBe(false)
    }
  })
})
