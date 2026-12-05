import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ApiError } from '@allemni/contract'
import { describe, expect, it, vi } from 'vitest'
import { fetchPage } from './web'

const FIXTURES = join(import.meta.dirname, '../../../e2e/fixtures/library')

/** Public test-net addresses (RFC 5737) stand in for real hosts; nothing leaves the process. */
const PUBLIC = '203.0.113.7'
const DNS: Record<string, string[]> = {
  'blog.example': [PUBLIC],
  'redirect.example': [PUBLIC],
  localhost: ['127.0.0.1', '::1'],
  'sneaky.example': [PUBLIC, '10.1.2.3'],
  'v6only.example': ['::ffff:7f00:1'],
}
const resolve = async (host: string): Promise<string[]> => DNS[host] ?? []

async function rejection(p: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await p.then(() => null, (e: unknown) => e)
  if (!(error instanceof ApiError)) throw new Error(`expected ApiError, got ${String(error)}`)
  return error
}

describe('fetchPage', () => {
  it('pulls the article text out of a page, leaving the navigation and footer', async () => {
    const html = await readFile(join(FIXTURES, 'article.html'), 'utf8')
    const fetch = vi.fn(async () => new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
    const page = await fetchPage('https://blog.example/istanbul', { fetch, resolve })
    expect(page.title).toBe("İstanbul'da bir gün")
    expect(page.text).toContain('Karşıya geçince bir simitçiden taze bir simit aldım.')
    expect(page.text).not.toContain('Tüm hakları saklıdır')
    expect(page.text).not.toContain('İletişim')
  })

  it.each([
    'http://127.0.0.1:47821/',
    'http://localhost/',
    'http://10.0.0.5/',
    'http://[::1]/',
    'http://100.100.1.1/',
    'http://169.254.169.254/latest/meta-data',
    'http://sneaky.example/',
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:a00:5]/',
    'http://[::127.0.0.1]/',
    'http://[64:ff9b::192.168.1.1]/',
    'http://[2002:c0a8:101::1]/',
    'http://[fe80::1]/',
    'http://0x7f.1/',
    'http://2130706433/',
    'http://224.0.0.1/',
    'http://v6only.example/',
  ])('refuses %s, which points into the Mac or its private network', async (url) => {
    const fetch = vi.fn(async () => new Response('secret'))
    const error = await rejection(fetchPage(url, { fetch, resolve }))
    expect(error).toMatchObject({ code: 'invalid_input', message: 'blocked_host' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('still reaches a public IPv6 host', async () => {
    const fetch = vi.fn(async () => new Response('<html><body><article><p>Merhaba dünya. Bugün hava çok güzel ve sokaklar kalabalık.</p></article></body></html>'))
    await expect(fetchPage('http://[2001:db8::1]/', { fetch, resolve })).resolves.toMatchObject({ text: expect.stringContaining('Merhaba') })
  })

  it('re-checks every redirect, so a public page cannot bounce to the router', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://192.168.1.1/' } }))
    const error = await rejection(fetchPage('https://redirect.example/', { fetch, resolve }))
    expect(error.message).toBe('blocked_host')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('gives up after 3 redirects', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 301, headers: { location: 'https://blog.example/again' } }))
    const error = await rejection(fetchPage('https://blog.example/', { fetch, resolve }))
    expect(error.message).toBe('too_many_redirects')
    expect(fetch).toHaveBeenCalledTimes(4)
  })

  it('stops reading a body over 5 MB', async () => {
    const big = `<html><body><p>${'a'.repeat(6 * 1024 * 1024)}</p></body></html>`
    const fetch = vi.fn(async () => new Response(big))
    expect((await rejection(fetchPage('https://blog.example/', { fetch, resolve }))).message).toBe('too_large')
  })

  it('refuses anything but http and https', async () => {
    const fetch = vi.fn(async () => new Response(''))
    expect((await rejection(fetchPage('file:///etc/passwd', { fetch, resolve }))).message).toBe('bad_url')
  })

  it('reports a page with no readable article', async () => {
    const fetch = vi.fn(async () => new Response('<html><body></body></html>'))
    expect((await rejection(fetchPage('https://blog.example/', { fetch, resolve }))).message).toBe('no_article')
  })
})
