/// <reference lib="webworker" />
import { cachePolicy } from './routes'

declare const self: ServiceWorkerGlobalScope
// Set per build, so every build installs a fresh worker and drops the previous shell.
declare const __BUILD_ID__: string

const CACHE = `allemni-shell-${__BUILD_ID__}`

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add('/'))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin) return
  const policy = cachePolicy(event.request.method, url)
  if (policy === 'cache-first') event.respondWith(cacheFirst(event.request))
  if (policy === 'network-first') event.respondWith(shell(event.request))
})

async function cacheFirst(request: Request): Promise<Response> {
  const cached = await caches.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) await (await caches.open(CACHE)).put(request, response.clone())
  return response
}

// The page is stored under '/' whatever its query (`?pair=…`), and served from the cache when the Mac is out of reach.
async function shell(request: Request): Promise<Response> {
  try {
    const response = await fetch(request)
    if (response.ok) await (await caches.open(CACHE)).put('/', response.clone())
    return response
  } catch {
    return (await caches.match('/')) ?? Response.error()
  }
}
