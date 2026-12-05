import { describe, expect, test } from 'vitest'
import { cachePolicy } from './routes'

const at = (path: string) => new URL(path, 'https://mac.tailnet.ts.net')

describe('service worker cache policy', () => {
  test.each(['/api/getAppState', '/api/x', '/audio/a.m4a', '/events', '/stt', '/stt?lang=tr', '/pair', '/unpair', '/sw.js'])(
    '%s always goes to the network',
    (path) => expect(cachePolicy('GET', at(path))).toBe('network'),
  )

  test('hashed assets and icons are served from the cache first', () => {
    expect(cachePolicy('GET', at('/assets/index-3f9a1c.js'))).toBe('cache-first')
    expect(cachePolicy('GET', at('/icons/icon-192.png'))).toBe('cache-first')
  })

  test('the page itself is fetched fresh and falls back to the cached shell offline', () => {
    expect(cachePolicy('GET', at('/'))).toBe('network-first')
    expect(cachePolicy('GET', at('/?pair=123456'))).toBe('network-first')
  })

  test('anything that is not a GET is never cached', () => {
    expect(cachePolicy('POST', at('/assets/index-3f9a1c.js'))).toBe('network')
  })
})
