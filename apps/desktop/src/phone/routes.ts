export type CachePolicy = 'network' | 'network-first' | 'cache-first'

// Only the static shell is cached. Data, audio, speech, events and pairing always go to the Mac.
export function cachePolicy(method: string, url: URL): CachePolicy {
  if (method !== 'GET') return 'network'
  if (url.pathname === '/') return 'network-first'
  if (/^\/(assets|icons)\/[^/]+$/.test(url.pathname)) return 'cache-first'
  return 'network'
}
