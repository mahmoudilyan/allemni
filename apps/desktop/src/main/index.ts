import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { EVENT_CHANNEL } from '@allemni/contract'
import { AgentSdkLlm, type LlmPort } from '@allemni/ai'
import { closeDb, isPlanSourceUrl, openDb, type Db } from '@allemni/db'
import { BrowserWindow, app, dialog, ipcMain, protocol, safeStorage, session, shell, utilityProcess } from 'electron'
import { createPregen, type Pregen } from './ai/pregen'
import { type AiRuntime, createAiRuntime, fakeLlmFromFixture, sdkExecutablePath } from './ai/runtime'
import { createSecretStore, type SecretStore } from './ai/secrets'
import { findClaudeCode, systemClaudeCodeProbe } from './ai/claude-code'
import { createElevenLabs } from './audio/elevenlabs'
import { createSimli, SIMLI_WS_ORIGIN } from './audio/simli'
import { fakeAudio, fakeElevenLabsFetch, fakeGoogleTtsFetch } from './audio/fake'
import { createGoogleTts } from './audio/google'
import { AUDIO_SCHEME, type AudioSources, audioProtocolHandler } from './audio/protocol'
import { createStt } from './audio/stt'
import { createTts } from './audio/tts'
import { devModes } from './dev'
import { demoSeedEnabled, seedDemo } from './dev-seed'
import { createEmbedder } from './embed/embedder'
import { fakeDialogPath, libraryFilePicker, registerIpc } from './ipc'
import { resolveDataDir, resolveMigrationsDir } from './paths'
import { withChangeEvents } from './phone/dispatch'
import { createPairing } from './phone/pairing'
import { createEventHub, startPhoneServer } from './phone/server'
import { FAKE_YT_DLP, findYtDlp, YTDLP_BIN } from './library/youtube'
import { releasePin } from './library/ytdlp-bin'
import { execRunner } from './proc'
import { hardenContents, hardenSession, isTrustedUrl } from './security'
import { createContext, createServices } from './services'
import { createPhone, fileFlagStore, voiceApi } from './services'
import { commonVoiceFolder, tatoebaClipFetcher } from './services/materials'
import { fixtureFetch } from './library/free/download'
import { createUpdateChecker, fileDismissStore, type UpdateChecker, updateMode } from './update/checker'
import { createInstaller, replaceableBundle } from './update/installer'

/** Light --color-surface from packages/ui/src/styles/tokens.css, painted before the renderer loads. */
const SURFACE_LIGHT = '#f9f6f2'

const devServerUrl = process.env['ELECTRON_RENDERER_URL']
/** apps/desktop, from the bundle at out/main. app.getAppPath() varies with how Electron was launched. */
const APP_ROOT = join(import.meta.dirname, '../..')
/** Lets startup finish before background generation competes for the model. */
const PREGEN_DELAY_MS = 10_000

let window: BrowserWindow | undefined
let db: Db | undefined
let pregen: Pregen | undefined
let phone: ReturnType<typeof createPhone> | undefined
let closing: Promise<void> | undefined
/** Drops queued clip synthesis and aborts a model download, so quitting leaves no `.part` file behind. */
let stopVoice: (() => Promise<unknown>) | undefined
/** Finishes the embedding batch in flight, aborts a search model download and ends the worker. */
let stopLibrary: (() => Promise<unknown>) | undefined
/** What e2e's stand-in yt-dlp release serves; it hands every call to the fake yt-dlp. */
const YTDLP_RELEASE_FIXTURE = 'e2e/fixtures/yt-dlp-release.sh'
/** Aborts a yt-dlp download in flight; the plan's setup resumes on the next launch. */
let stopSetup: (() => void) | undefined
/** Asks GitHub for a newer release (packaged app only); null in dev and e2e unless faked. */
let updates: UpdateChecker | undefined

async function createUpdates(userData: string): Promise<UpdateChecker | undefined> {
  const mode = updateMode(app.isPackaged, process.env)
  if (mode.kind === 'off') return undefined
  const workDir = join(userData, 'updates')
  // What the last update left behind (the staged app and the swap script) once it has run.
  await rm(workDir, { recursive: true, force: true }).catch(() => {})
  const bundle = mode.kind === 'github' ? await replaceableBundle(process.execPath) : null
  return createUpdateChecker({
    current: app.getVersion(),
    fetch,
    store: fileDismissStore(join(userData, 'update.json')),
    openExternal: (url) => shell.openExternal(url),
    installer: bundle ? createInstaller({ fetch, bundle, workDir }) : null,
    quit: () => app.quit(),
    // The phone never shows the notice, so the status goes to the window only.
    onChange: (status) => window?.webContents.send(EVENT_CHANNEL, { type: 'update.status', status }),
    fake: mode.kind === 'fake' ? mode.release : undefined,
  })
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 720,
    minHeight: 560,
    titleBarStyle: 'hiddenInset',
    backgroundColor: SURFACE_LIGHT,
    show: false,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  })
  hardenContents(win.webContents, { isPlanSource: (url) => (db ? isPlanSourceUrl(db, url) : Promise.resolve(false)) })
  win.once('ready-to-show', () => win.show())
  win.on('closed', () => (window = undefined))
  if (devServerUrl) void win.loadURL(devServerUrl)
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  return win
}

/** The SDK resolves its per-platform binary package relative to itself, so resolve from there too. */
function resolveFromSdk(id: string): string {
  const require = createRequire(import.meta.url)
  return createRequire(require.resolve('@anthropic-ai/claude-agent-sdk')).resolve(id)
}

async function createAi(db: Db, secrets: SecretStore): Promise<AiRuntime> {
  const executablePath = sdkExecutablePath({ isPackaged: app.isPackaged, resolve: resolveFromSdk, platform: process.platform, arch: process.arch })
  // Development and e2e only: a packaged app never reads the fake.
  const override: LlmPort | undefined =
    process.env['ALLEMNI_FAKE_AI'] && !app.isPackaged
      ? await fakeLlmFromFixture(join(APP_ROOT, 'e2e/fixtures/fake-ai.json'), { delayMs: Number(process.env['ALLEMNI_FAKE_AI_DELAY_MS'] ?? 0) || 0 })
      : undefined
  return createAiRuntime({
    db,
    clock: () => new Date(),
    secrets,
    connect: (auth, ledger) => new AgentSdkLlm({ auth, ledger, executablePath }),
    findClaudeCode: () => findClaudeCode(systemClaudeCodeProbe(app.getPath('home'))),
    override,
  })
}

async function start(): Promise<void> {
  // Simli's signalling websocket is the video tutor's only request; its media runs over WebRTC.
  const devOrigins = devServerUrl ? [new URL(devServerUrl).origin, new URL(devServerUrl).origin.replace(/^http/, 'ws')] : []
  const allowedOrigins = [...devOrigins, SIMLI_WS_ORIGIN]
  hardenSession(session.defaultSession, allowedOrigins)
  db = await openDb({
    dataDir: resolveDataDir(process.env, app.getPath('userData')),
    migrationsFolder: resolveMigrationsDir(app.isPackaged, process.resourcesPath, APP_ROOT),
  })
  const userData = app.getPath('userData')
  const hub = createEventHub()
  const audioDir = join(userData, 'audio')
  const tmpDir = join(app.getPath('temp'), 'allemni')
  const opened = db
  // Development and e2e only: free sources and Tatoeba audio come from fixtures, never the network.
  const freeFetch = !app.isPackaged && process.env['ALLEMNI_FAKE_SOURCES'] === '1' ? fixtureFetch(join(APP_ROOT, 'e2e/fixtures/library')) : fetch
  const audioSources: AudioSources = {
    clips: audioDir,
    tatoeba: { dir: join(audioDir, 'tatoeba'), fetchClip: tatoebaClipFetcher(opened, freeFetch) },
    commonVoice: (sourceId) => commonVoiceFolder(opened, sourceId),
  }
  protocol.handle(AUDIO_SCHEME, audioProtocolHandler(audioSources))
  const dev = devModes(app.isPackaged, process.env)
  const audio = dev.fakeAudio ? fakeAudio(join(APP_ROOT, 'e2e/fixtures/merhaba.m4a')) : { runner: execRunner, exists: existsSync }
  const secrets = createSecretStore({ safeStorage, userDataDir: userData })
  const eleven = createElevenLabs({ key: () => secrets.read('elevenlabs'), fetch: dev.fakeAudio ? fakeElevenLabsFetch() : fetch })
  const google = createGoogleTts({ key: () => secrets.read('google'), fetch: dev.fakeAudio ? fakeGoogleTtsFetch() : fetch })
  // e2e never reaches Simli: with fake audio no key is accepted.
  const simli = createSimli({ key: () => (dev.fakeAudio ? null : secrets.read('simli')), fetch })
  const modelDir = join(userData, 'models', 'multilingual-e5-small')
  const embedder = createEmbedder({
    dir: modelDir,
    // Development and e2e only: a packaged app always embeds with the real model.
    fake: !app.isPackaged && process.env['ALLEMNI_FAKE_EMBED'] === '1',
    fetch,
    spawn: () => utilityProcess.fork(join(import.meta.dirname, 'embed-worker.js'), [modelDir], { serviceName: 'Allemni Search' }),
  })
  const ctx = await createContext({
    db,
    embedder,
    ai: await createAi(db, secrets),
    tts: createTts({ runner: audio.runner, dir: audioDir, tmpDir, eleven, google }),
    secrets,
    eleven,
    google,
    simli,
    stt: createStt({ runner: audio.runner, exists: audio.exists, modelDir: join(userData, 'models'), tmpDir, fetch }),
    emit: (e) => {
      window?.webContents.send(EVENT_CHANNEL, e)
      hub.emit(e)
    },
  })
  if (demoSeedEnabled(app.isPackaged, process.env)) await seedDemo(ctx)
  pregen = createPregen(ctx)
  const pairing = createPairing({ db, clock: () => new Date() })
  phone = createPhone(ctx, {
    runner: execRunner,
    exists: existsSync,
    // Development and e2e only: a packaged app always goes through Tailscale.
    local: dev.phoneLocal,
    store: fileFlagStore(join(userData, 'phone.json')),
    pairing,
    startServer: ({ port, allowedHosts }) =>
      startPhoneServer({
        // Same api, but clips play over HTTP from the phone server's /audio route.
        api: { ...api, speak: voiceApi({ ...ctx, audioUrl: (key) => `/audio/${key}.m4a` }).speak },
        pairing,
        port,
        allowedHosts,
        staticDir: join(import.meta.dirname, '../phone'),
        audio: audioSources,
        events: hub,
        secureCookie: dev.secureCookie,
      }),
  })
  const pickFiles = libraryFilePicker(
    (opts) => (window ? dialog.showOpenDialog(window, opts) : dialog.showOpenDialog(opts)),
    fakeDialogPath(app.isPackaged, process.env),
  )
  // Development and e2e only: a packaged app always runs the learner's own yt-dlp.
  const fakeYtDlp = !app.isPackaged && process.env['ALLEMNI_FAKE_SOURCES'] === '1' && !dev.ytDlpRelease ? join(APP_ROOT, FAKE_YT_DLP) : null
  const binDir = join(userData, 'bin')
  // Development and e2e only: with a stand-in release, only the app's own downloaded copy counts, never Homebrew's.
  const ownCopy = join(binDir, YTDLP_BIN)
  const ytDlpExists = dev.ytDlpRelease ? (path: string) => path === ownCopy && existsSync(path) : existsSync
  const youtube = { ytDlp: () => findYtDlp(ytDlpExists, fakeYtDlp, binDir), tmpDir: app.getPath('temp') }
  const setup = dev.ytDlpRelease
    ? { binDir, fetch: fixtureFetch(dev.ytDlpRelease), pin: await releasePin(join(APP_ROOT, YTDLP_RELEASE_FIXTURE)) }
    : { binDir, fetch: freeFetch }
  const pickFolder = async () => {
    const picked = await (window ? dialog.showOpenDialog(window, { properties: ['openDirectory'] }) : dialog.showOpenDialog({ properties: ['openDirectory'] }))
    return picked.canceled ? null : picked.filePaths[0] ?? null
  }
  const materials = { fetch: freeFetch, workDir: join(tmpDir, 'free-sources'), pickFolder }
  updates = await createUpdates(userData)
  const services = createServices(ctx, { pregen, phone: phone.api, library: { pickFiles }, youtube, materials, setup, update: updates })
  const api = withChangeEvents(services.api, ctx.emit)
  registerIpc(ipcMain, api, (url) => isTrustedUrl(url, devServerUrl))
  stopVoice = () => Promise.all([ctx.prefetch.stop(), api.cancelSttDownload().catch(() => {})])
  stopLibrary = () => Promise.all([api.cancelSearchModelDownload().catch(() => {}), ctx.indexer.stop()]).then(() => embedder.stop())
  stopSetup = () => {
    services.planSetup.stop()
    services.drafts.stop()
  }
  // Chunks added before the last quit may still be waiting for their embeddings.
  ctx.indexer.kick()
  window = createWindow()
  setTimeout(() => pregen?.kick(), PREGEN_DELAY_MS)
  updates?.start()
  phone.restore().catch((error: unknown) => console.error('[phone] could not restore phone access', error))
  // The demo learner's setup is a still for the screenshots, so it never runs.
  if (!demoSeedEnabled(app.isPackaged, process.env)) {
    services.planSetup.resume().catch((error: unknown) => console.error('[setup] could not resume plan setup', error))
    services.drafts.resume().catch((error: unknown) => console.error('[drafts] could not resume plan drafts', error))
  }
}

// Privileges must be registered before ready. `stream` lets <audio> seek with range requests.
protocol.registerSchemesAsPrivileged([{ scheme: AUDIO_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } }])

// Development and e2e only: a private userData (single-instance lock, audio cache, phone.json) per run.
const userDataDir = devModes(app.isPackaged, process.env).userDataDir
if (userDataDir) app.setPath('userData', userDataDir)

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!window) return
    if (window.isMinimized()) window.restore()
    window.focus()
  })
  app.on('activate', () => {
    if (app.isReady() && db && !window) window = createWindow()
  })
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', (event) => {
    if (!db) return
    event.preventDefault()
    const open = db
    // Stop the phone server and generation first: an aborted run stores nothing, and the database must outlive both.
    const stopPhone = () => phone?.shutdown().catch((error: unknown) => console.error('[phone] shutdown failed', error))
    stopSetup?.()
    updates?.stop()
    closing ??= Promise.all([stopPhone(), pregen?.stop(), stopVoice?.(), stopLibrary?.()]).then(() => closeDb(open)).finally(() => {
      db = undefined
      app.quit()
    })
  })
  // Electron emits ready only after ESM evaluation, so never await it at module scope.
  void app
    .whenReady()
    .then(start)
    .catch((error: unknown) => {
      console.error('[main] startup failed', error)
      dialog.showErrorBox('Allemni', error instanceof Error ? error.message : String(error))
      app.exit(1)
    })
}
