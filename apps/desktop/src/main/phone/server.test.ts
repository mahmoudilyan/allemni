import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest, type IncomingMessage } from 'node:http'
import { connect } from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppEvent, StepDTO, AllemniApi } from '@allemni/contract'
import { closeDb, getFirstUser, listEvidence, openDb, type Db } from '@allemni/db'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApi, createContext } from '../services'
import { dispatch, withChangeEvents } from './dispatch'
import { createPairing, type Pairing } from './pairing'
import { createEventHub, startPhoneServer, type PhoneServer } from './server'

const ALPHABET = 'tr.a1.pronunciation.alphabet-letters'
const CLIP = `${'a'.repeat(64)}.m4a`
const TAILNET_HOST = 'mac.tail1234.ts.net'

let root: string
let db: Db
let api: AllemniApi
let hub: ReturnType<typeof createEventHub>
let transcribe: ReturnType<typeof vi.fn<AllemniApi['transcribe']>>
let now: Date
let pairing: Pairing
let server: PhoneServer

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'allemni-phone-'))
  await mkdir(join(root, 'static/assets'), { recursive: true })
  await mkdir(join(root, 'audio'))
  await writeFile(join(root, 'static/index.html'), '<!doctype html><title>Allemni</title>')
  await writeFile(join(root, 'static/assets/index-abc123.js'), 'console.log(1)')
  await writeFile(join(root, 'audio', CLIP), Buffer.from('0123456789'))
  await writeFile(join(root, 'secret.txt'), 'secret')
  db = await openDb({ dataDir: join(root, 'db') })
  hub = createEventHub()
  const ctx = await createContext({ db, emit: hub.emit })
  transcribe = vi.fn<AllemniApi['transcribe']>(async () => ({ text: 'merhaba' }))
  api = withChangeEvents({ ...createApi(ctx), transcribe }, hub.emit)
  await api.completeOnboarding({
    displayName: 'Mahmoud',
    locale: 'ar',
    timeZone: 'Europe/Istanbul',
    targetLevel: 'A2',
    deadline: null,
    minutesPerDay: 20,
  })
})

afterAll(async () => {
  await closeDb(db)
  await rm(root, { recursive: true, force: true })
})

beforeEach(async () => {
  now = new Date()
  pairing = createPairing({ db, clock: () => now })
  server = await startPhoneServer({
    api,
    pairing,
    port: 0,
    allowedHosts: () => [TAILNET_HOST],
    staticDir: join(root, 'static'),
    audio: { clips: join(root, 'audio') },
    events: hub,
    secureCookie: true,
  })
})

afterEach(async () => {
  await server.close()
})

interface Res {
  status: number
  headers: IncomingMessage['headers']
  text: string
}

function call(
  method: string,
  path: string,
  o: { headers?: Record<string, string>; body?: string | Uint8Array; cookie?: string } = {},
): Promise<Res> {
  const headers: Record<string, string> = { ...(method === 'POST' ? { 'X-Allemni': '1' } : {}), ...o.headers }
  if (o.cookie) headers['Cookie'] = `tm_device=${o.cookie}`
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port: server.port, method, path, headers }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('end', () => {
        const result = { status: res.statusCode ?? 0, headers: res.headers, text: Buffer.concat(chunks).toString() }
        // The server may answer a large body before reading it; let the upload drain before the server closes.
        if (req.writableFinished) resolve(result)
        else req.once('finish', () => resolve(result))
      })
    })
    req.on('error', reject)
    req.end(o.body)
  })
}

const post = (path: string, body: unknown, o: { cookie?: string; headers?: Record<string, string> } = {}) =>
  call('POST', path, { ...o, headers: { 'Content-Type': 'application/json', ...o.headers }, body: JSON.stringify(body) })

async function pairDevice(): Promise<string> {
  const res = await post('/pair', { code: pairing.newCode().code, name: 'iPhone' })
  const token = /tm_device=([^;]+)/.exec(String(res.headers['set-cookie']))?.[1]
  if (!token) throw new Error(`no cookie: ${res.status} ${res.text}`)
  return token
}

/** Reads SSE frames until one matches. */
function waitForEvent(cookie: string, match: (e: AppEvent) => boolean, trigger: () => Promise<unknown>): Promise<AppEvent> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port: server.port, path: '/events', headers: { Cookie: `tm_device=${cookie}` } },
      (res) => {
        if (res.statusCode !== 200) return reject(new Error(`status ${res.statusCode}`))
        expect(res.headers['content-type']).toBe('text/event-stream')
        let buffered = ''
        res.on('data', (chunk: Buffer) => {
          buffered += chunk.toString()
          for (const frame of buffered.split('\n\n').slice(0, -1)) {
            const data = /^data: (.*)$/m.exec(frame)?.[1]
            if (!data) continue
            const event = JSON.parse(data) as AppEvent
            if (match(event)) {
              req.destroy()
              resolve(event)
            }
          }
          buffered = buffered.slice(buffered.lastIndexOf('\n\n') + 2)
        })
        trigger().catch(reject)
      },
    )
    req.on('error', (e) => (e.message === 'socket hang up' ? undefined : reject(e)))
    req.end()
  })
}

function reviewsStep(steps: StepDTO[]): Extract<StepDTO, { kind: 'reviews' }> {
  const found = steps.find((s): s is Extract<StepDTO, { kind: 'reviews' }> => s.kind === 'reviews')
  if (!found) throw new Error('no reviews step')
  return found
}

describe('phone server: strangers', () => {
  it('no cookie → 401 on api, audio, events, stt, unpair; static is public', async () => {
    expect((await post('/api/getAppState', {})).status).toBe(401)
    expect((await call('GET', `/audio/${CLIP}`)).status).toBe(401)
    expect((await call('GET', '/events')).status).toBe(401)
    expect((await call('POST', '/stt?lang=tr', { headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array(10) })).status).toBe(401)
    expect((await post('/unpair', {})).status).toBe(401)
    expect(transcribe).not.toHaveBeenCalled()

    const index = await call('GET', '/')
    expect(index.status).toBe(200)
    expect(index.text).toContain('Allemni')
    expect(index.headers['content-type']).toMatch(/^text\/html/)
    expect(index.headers['cache-control']).toBe('no-store')
    const asset = await call('GET', '/assets/index-abc123.js')
    expect(asset.status).toBe(200)
    expect(asset.headers['cache-control']).toContain('immutable')
  })

  it('a forged cookie is 401', async () => {
    expect((await post('/api/getAppState', {}, { cookie: 'A'.repeat(43) })).status).toBe(401)
    expect((await post('/api/getAppState', {}, { cookie: '../../etc' })).status).toBe(401)
  })

  it('wrong Host → 421 on every route, even with a valid cookie', async () => {
    const cookie = await pairDevice()
    const evil = { Host: 'evil.example' }
    expect((await call('GET', '/', { headers: evil })).status).toBe(421)
    expect((await post('/api/getAppState', {}, { cookie, headers: evil })).status).toBe(421)
    expect((await post('/pair', { code: '123456', name: 'x' }, { headers: evil })).status).toBe(421)
    expect((await call('GET', '/events', { cookie, headers: evil })).status).toBe(421)
    expect((await call('GET', '/', { headers: { Host: `${TAILNET_HOST}.evil.example` } })).status).toBe(421)
    expect((await call('GET', '/', { headers: { Host: TAILNET_HOST } })).status).toBe(200)
    expect((await call('GET', '/', { headers: { Host: `localhost:${server.port}` } })).status).toBe(200)
  })

  it('POST without X-Allemni → 403', async () => {
    const cookie = await pairDevice()
    const noHeader = { 'X-Allemni': '' }
    expect((await post('/api/getAppState', {}, { cookie, headers: noHeader })).status).toBe(403)
    expect((await post('/pair', { code: pairing.newCode().code, name: 'x' }, { headers: noHeader })).status).toBe(403)
  })

  it('listens on loopback only: the LAN address refuses the connection', async () => {
    const lan = Object.values(networkInterfaces())
      .flat()
      .find((i) => i !== undefined && i.family === 'IPv4' && !i.internal)
    const reach = (host: string) =>
      new Promise<string>((resolve) => {
        const socket = connect({ host, port: server.port }, () => {
          socket.destroy()
          resolve('connected')
        })
        socket.on('error', (e: NodeJS.ErrnoException) => resolve(e.code ?? 'error'))
      })
    expect(await reach('127.0.0.1')).toBe('connected')
    if (lan) expect(await reach(lan.address)).not.toBe('connected')
  })

  it('sends security headers and no CORS headers', async () => {
    const res = await call('GET', '/', { headers: { Origin: 'https://evil.example' } })
    expect(res.headers['content-security-policy']).toBe(
      "default-src 'self'; media-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src https://www.youtube-nocookie.com; frame-ancestors 'none'",
    )
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['referrer-policy']).toBe('no-referrer')
    expect(Object.keys(res.headers).filter((h) => h.startsWith('access-control-'))).toEqual([])
  })

  it('static never escapes staticDir, even for a paired device', async () => {
    const cookie = await pairDevice()
    for (const path of ['/assets/../../secret.txt', '/assets/%2e%2e%2f%2e%2e%2fsecret.txt', '/icons/..%2f..%2fsecret.txt', '/secret.txt']) {
      const res = await call('GET', path, { cookie })
      expect(res.status, path).toBe(404)
      expect(res.text).not.toContain('secret')
    }
  })
})

describe('phone server: pairing', () => {
  it('a valid code sets the device cookie with exact flags', async () => {
    const res = await post('/pair', { code: pairing.newCode().code, name: 'iPhone' })
    expect(res.status).toBe(200)
    expect(JSON.parse(res.text)).toEqual({ ok: true, data: null })
    const cookie = String(res.headers['set-cookie'])
    expect(cookie).toMatch(/^tm_device=[A-Za-z0-9_-]{43}; /)
    expect(cookie.split('; ').slice(1).sort()).toEqual(['HttpOnly', 'Max-Age=31536000', 'Path=/', 'SameSite=Strict', 'Secure'])
  })

  it('the local dev server sets the cookie without Secure, so plain http://127.0.0.1 keeps it', async () => {
    await server.close()
    server = await startPhoneServer({
      api,
      pairing,
      port: 0,
      allowedHosts: () => [],
      staticDir: join(root, 'static'),
      audio: { clips: join(root, 'audio') },
      events: hub,
      secureCookie: false,
    })
    const res = await post('/pair', { code: pairing.newCode().code, name: 'iPhone' })
    const cookie = String(res.headers['set-cookie'])
    expect(cookie.split('; ').slice(1).sort()).toEqual(['HttpOnly', 'Max-Age=31536000', 'Path=/', 'SameSite=Strict'])
  })

  it('the same code twice → invalid', async () => {
    const { code } = pairing.newCode()
    expect((await post('/pair', { code, name: 'iPhone' })).status).toBe(200)
    const again = await post('/pair', { code, name: 'iPad' })
    expect(again.status).toBe(400)
    expect(JSON.parse(again.text)).toEqual({ ok: false, error: 'invalid' })
    expect(again.headers['set-cookie']).toBeUndefined()
  })

  it('5 wrong codes → locked (429), and the right code then fails too', async () => {
    const { code } = pairing.newCode()
    const wrong = code === '000000' ? '111111' : '000000'
    const statuses: number[] = []
    for (let i = 0; i < 5; i++) statuses.push((await post('/pair', { code: wrong, name: 'x' })).status)
    expect(statuses).toEqual([400, 400, 400, 400, 429])
    const right = await post('/pair', { code, name: 'iPhone' })
    expect(right.status).toBe(429)
    expect(JSON.parse(right.text)).toEqual({ ok: false, error: 'locked' })
  })

  it('a code after 5 minutes → expired', async () => {
    const { code } = pairing.newCode()
    now = new Date(now.getTime() + 5 * 60_000 + 1)
    const res = await post('/pair', { code, name: 'iPhone' })
    expect(res.status).toBe(400)
    expect(JSON.parse(res.text)).toEqual({ ok: false, error: 'expired' })
  })

  it('malformed pair body → 400', async () => {
    expect((await post('/pair', { code: 12, name: 'x' })).status).toBe(400)
    expect((await call('POST', '/pair', { body: '{nope' })).status).toBe(400)
  })
})

describe('phone server: paired device', () => {
  it('getAppState → 200 envelope; desktop-only and unknown methods → 404', async () => {
    const cookie = await pairDevice()
    const res = await post('/api/getAppState', undefined, { cookie })
    expect(res.status).toBe(200)
    expect(JSON.parse(res.text)).toMatchObject({ ok: true, data: { user: { displayName: 'Mahmoud' } } })
    expect((await post('/api/configureAi', { mode: 'none' }, { cookie })).status).toBe(404)
    expect((await post('/api/createPairingCode', undefined, { cookie })).status).toBe(404)
    expect((await post('/api/toString', undefined, { cookie })).status).toBe(404)
    expect((await post('/api/__proto__', undefined, { cookie })).status).toBe(404)
  })

  it('Gurus: the phone reads them; every Guru write is 404, even with valid input, and changes nothing', async () => {
    const cookie = await pairDevice()
    const listed = await post('/api/listGurus', undefined, { cookie })
    expect(listed.status).toBe(200)
    const gurus = (JSON.parse(listed.text) as { data: { id: string; name: string; origin: string }[] }).data
    const ahmet = gurus.find((g) => g.name === 'Ahmet')
    if (!ahmet) throw new Error('no Ahmet')
    expect((await post('/api/getGuru', { id: ahmet.id }, { cookie })).status).toBe(200)
    const plan = (await api.getAppState()).plans[0]
    const draft = {
      name: 'Nermin Teyze', face: 'N', color: 'a', role: 'Neighbour', personality: '', speaks: ['tr'], explainsIn: [],
      correction: 'gentle', skills: [{ id: 'cefr-method', kind: 'method' }], voice: null,
    }
    const writes: [string, unknown][] = [
      ['createGuru', draft],
      ['updateGuru', { id: ahmet.id, voice: { provider: 'mac' } }],
      ['copyGuru', { id: ahmet.id, movePlans: true }],
      ['deleteGuru', { id: ahmet.id }],
      ['setPlanGuru', { planId: plan?.id, guruId: ahmet.id }],
      ['previewGuruVoice', { voice: { provider: 'mac' }, lang: 'tr' }],
      ['greetGuru', { name: 'Nermin', role: 'Neighbour', personality: '', speaks: ['tr'], explainsIn: [], correction: 'gentle' }],
    ]
    for (const [method, input] of writes) expect((await post(`/api/${method}`, input, { cookie })).status, method).toBe(404)
    expect(await api.listGurus()).toEqual(gurus)
  })

  it('plans written by AI: every draft method is 404 on the phone, even with valid input, and no draft is made', async () => {
    const cookie = await pairDevice()
    const input = { kind: 'language', language: 'de', start: { mode: 'new' }, targetLevel: 'A2', explanationLocale: 'en', nativeLanguage: 'ar', minutesPerDay: 20 }
    const plan = (await api.getAppState()).plans[0]
    const id = '00000000-0000-4000-8000-000000000001'
    const calls: [string, unknown][] = [
      ['estimatePlan', input],
      ['draftPlan', input],
      ['listPlanDrafts', {}],
      ['getPlanDraft', { id }],
      ['cancelPlanDraft', { id }],
      ['rewritePlanDraft', { id }],
      ['discardPlanDraft', { id }],
      ['makePlanFromDraft', { draftId: id }],
      ['writeNextRung', { id: plan?.id }],
    ]
    for (const [method, body] of calls) expect((await post(`/api/${method}`, body, { cookie })).status, method).toBe(404)
    expect(await api.listPlanDrafts()).toEqual([])
    // The plan itself, with its ladder, is readable.
    const plans = await post('/api/listPlans', undefined, { cookie })
    expect(plans.status).toBe(200)
    expect(JSON.parse(plans.text)).toMatchObject({ ok: true, data: [expect.objectContaining({ ladder: expect.any(Array), kind: 'language' })] })
  })

  it('Today: getToday is 200 with every plan; movePlan is 404 and changes no order (Plan 14)', async () => {
    const cookie = await pairDevice()
    const plans = (await api.getAppState()).plans
    const today = await post('/api/getToday', undefined, { cookie })
    expect(today.status).toBe(200)
    expect(JSON.parse(today.text)).toMatchObject({ ok: true, data: { plans: plans.map((p) => expect.objectContaining({ planId: p.id })) } })
    expect((await post('/api/movePlan', { id: plans[0]?.id, direction: 'down' }, { cookie })).status).toBe(404)
    expect((await api.listPlans()).map((p) => p.id)).toEqual(plans.map((p) => p.id))
  })

  it('invalid input comes back as an invalid_input envelope', async () => {
    const cookie = await pairDevice()
    const res = await post('/api/setLocale', { locale: 'fr' }, { cookie })
    expect(JSON.parse(res.text)).toMatchObject({ ok: false, error: { code: 'invalid_input', issues: ['locale'] } })
  })

  it('a revoked device → 401; /unpair revokes itself and clears the cookie', async () => {
    const cookie = await pairDevice()
    const device = await pairing.authenticate(cookie)
    if (!device) throw new Error('not paired')
    await pairing.revoke(device.id)
    expect((await post('/api/getAppState', undefined, { cookie })).status).toBe(401)

    const second = await pairDevice()
    const res = await post('/unpair', undefined, { cookie: second })
    expect(res.status).toBe(200)
    expect(String(res.headers['set-cookie'])).toMatch(/^tm_device=; .*Max-Age=0/)
    expect((await post('/api/getAppState', undefined, { cookie: second })).status).toBe(401)
  })

  it('submitReview twice with the same submissionId → one review', async () => {
    const cookie = await pairDevice()
    await post('/api/completeNewNode', { nodeId: ALPHABET }, { cookie })
    const session = JSON.parse((await post('/api/startSession', undefined, { cookie })).text) as { data: { steps: StepDTO[] } }
    const [card] = reviewsStep(session.data.steps).cards
    if (!card) throw new Error('no card')
    const user = await getFirstUser(db)
    if (!user) throw new Error('no user')
    const before = (await listEvidence(db, user.id)).length
    const input = { submissionId: randomUUID(), cardId: card.cardId, outcome: { correct: true, hintsUsed: 0, attempts: 1 } }
    const first = JSON.parse((await post('/api/submitReview', input, { cookie })).text) as { data: { duplicate: boolean } }
    const second = JSON.parse((await post('/api/submitReview', input, { cookie })).text) as { data: { duplicate: boolean } }
    expect([first.data.duplicate, second.data.duplicate]).toEqual([false, true])
    expect(await listEvidence(db, user.id)).toHaveLength(before + 1)
  })

  it('serves audio clips with ranges; rejects other names', async () => {
    const cookie = await pairDevice()
    const full = await call('GET', `/audio/${CLIP}`, { cookie })
    expect(full.status).toBe(200)
    expect(full.headers['content-type']).toBe('audio/mp4')
    expect(full.headers['accept-ranges']).toBe('bytes')
    expect(full.text).toBe('0123456789')
    const part = await call('GET', `/audio/${CLIP}`, { cookie, headers: { Range: 'bytes=2-4' } })
    expect(part.status).toBe(206)
    expect(part.headers['content-range']).toBe('bytes 2-4/10')
    expect(part.text).toBe('234')
    expect((await call('GET', `/audio/${CLIP}`, { cookie, headers: { Range: 'bytes=20-30' } })).status).toBe(416)
    expect((await call('GET', `/audio/${'b'.repeat(64)}.m4a`, { cookie })).status).toBe(404)
    expect((await call('GET', '/audio/..%2fsecret.txt', { cookie })).status).toBe(404)
    expect((await call('GET', '/audio/x.m4a', { cookie })).status).toBe(404)
  })

  it('/stt hands the WAV bytes and lang to transcribe', async () => {
    const cookie = await pairDevice()
    transcribe.mockClear()
    const res = await call('POST', '/stt?lang=tr', { cookie, headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array([1, 2, 3]) })
    expect(JSON.parse(res.text)).toEqual({ ok: true, data: { text: 'merhaba' } })
    const input = transcribe.mock.calls[0]?.[0]
    expect(input?.lang).toBe('tr')
    expect([...(input?.audio ?? [])]).toEqual([1, 2, 3])
  })
})

describe('phone server: limits', () => {
  it('API body 64 KB + 1 → 413', async () => {
    const cookie = await pairDevice()
    const body = 'x'.repeat(64 * 1024 + 1)
    expect((await call('POST', '/api/getAppState', { cookie, headers: { 'Content-Type': 'application/json' }, body })).status).toBe(413)
    expect((await call('POST', '/pair', { headers: { 'Content-Type': 'application/json' }, body })).status).toBe(413)
  })

  it('/stt 2 MB + 1 → 413', async () => {
    const cookie = await pairDevice()
    const body = new Uint8Array(2 * 1024 * 1024 + 1)
    expect((await call('POST', '/stt?lang=tr', { cookie, headers: { 'Content-Type': 'audio/wav' }, body })).status).toBe(413)
    const chunked = { 'Content-Type': 'audio/wav', 'Transfer-Encoding': 'chunked' }
    expect((await call('POST', '/stt?lang=tr', { cookie, headers: chunked, body })).status).toBe(413)
    expect(transcribe).not.toHaveBeenCalledWith(expect.objectContaining({ audio: expect.objectContaining({ byteLength: body.byteLength }) }))
  })

  it('the 21st /stt in a minute from one device → 429', async () => {
    const cookie = await pairDevice()
    const stt = () => call('POST', '/stt?lang=tr', { cookie, headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array(4) })
    const statuses: number[] = []
    for (let i = 0; i < 21; i++) statuses.push((await stt()).status)
    expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true)
    expect(statuses[20]).toBe(429)
    const other = await pairDevice()
    expect((await call('POST', '/stt?lang=tr', { cookie: other, headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array(4) })).status).toBe(200)
  })
})

describe('phone server: events', () => {
  it('/events receives data.changed after a submitReview made through IPC dispatch', async () => {
    const cookie = await pairDevice()
    await api.completeNewNode({ nodeId: ALPHABET })
    const [card] = reviewsStep((await api.startSession()).steps).cards
    if (!card) throw new Error('no card')
    const input = { submissionId: randomUUID(), cardId: card.cardId, outcome: { correct: false, hintsUsed: 0, attempts: 1 } }
    const event = await waitForEvent(cookie, (e) => e.type === 'data.changed', async () => {
      const result = await dispatch(api, 'submitReview', input)
      expect(result.ok).toBe(true)
    })
    expect(event).toEqual({ type: 'data.changed', scope: 'session' })
  })

  it('close() ends open event streams', async () => {
    const cookie = await pairDevice()
    const ended = new Promise<void>((resolve) => {
      httpRequest({ host: '127.0.0.1', port: server.port, path: '/events', headers: { Cookie: `tm_device=${cookie}` } }, (res) => {
        res.resume()
        res.on('close', () => resolve())
        void server.close()
      }).end()
    })
    await ended
  })
})
