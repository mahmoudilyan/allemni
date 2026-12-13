import { shell, type Session, type WebContents, type WebFrameMain } from 'electron'

/** Lesson clips play from YouTube itself, in this one embed origin. */
export const CLIP_ORIGIN = 'https://www.youtube-nocookie.com'
// file:// pages send no Referer, and YouTube refuses some embeds without one ("Error 153").
const CLIP_REFERER = 'https://mahmoudilyan.github.io/'

/** Licence and source pages the app links to; they open in the learner's browser. */
const EXTERNAL_HOSTS = new Set(['tatoeba.org', 'creativecommons.org', 'commonvoice.mozilla.org', 'kaikki.org', 'github.com', 'elevenlabs.io', 'console.cloud.google.com', 'app.simli.com'])

/** Push-to-talk needs the microphone; every other permission, the camera included, is denied. */
export function allowsPermission(permission: string, mediaTypes: readonly string[]): boolean {
  return permission === 'media' && mediaTypes.length > 0 && mediaTypes.every((type) => type === 'audio')
}

/**
 * The app may open a clip frame, and the YouTube player inside it may load what it needs.
 * `frameOrigins` are the origins of the requesting frame and its ancestors.
 */
export function allowsClipRequest(url: string, resourceType: string, frameOrigins: readonly string[]): boolean {
  if (resourceType === 'subFrame' && URL.canParse(url) && new URL(url).origin === CLIP_ORIGIN) return true
  return frameOrigins.includes(CLIP_ORIGIN)
}

export function clipFrameHeaders(url: string, resourceType: string, headers: Record<string, string>): Record<string, string> {
  if (resourceType !== 'subFrame' || !URL.canParse(url) || new URL(url).origin !== CLIP_ORIGIN) return headers
  if (Object.keys(headers).some((name) => name.toLowerCase() === 'referer')) return headers
  return { ...headers, Referer: CLIP_REFERER }
}

export function opensExternally(url: string): boolean {
  if (!URL.canParse(url)) return false
  const parsed = new URL(url)
  return parsed.protocol === 'https:' && EXTERNAL_HOSTS.has(parsed.hostname)
}

/** Allemni's own releases on GitHub: the only links the update notice may open. */
const UPDATE_PATH = '/mahmoudilyan/allemni/releases/'

/** An https page of Allemni's releases on github.com (no other host, port, credentials or repository). */
export function opensUpdateLink(url: string): boolean {
  if (url.length > 500 || !URL.canParse(url)) return false
  const parsed = new URL(url)
  return (
    parsed.protocol === 'https:' &&
    parsed.hostname === 'github.com' &&
    parsed.port === '' &&
    parsed.username === '' &&
    parsed.password === '' &&
    parsed.pathname.startsWith(UPDATE_PATH) &&
    !parsed.pathname.includes('..')
  )
}

function frameOrigins(frame: WebFrameMain | null | undefined): string[] {
  const origins: string[] = []
  try {
    for (let f = frame; f; f = f.parent) origins.push(f.origin)
  } catch {
    // A frame that navigated away or closed mid-request has no origin to report.
  }
  return origins
}

/** Local files, the dev server and lesson clips only: every other request is cancelled, every permission but the microphone denied. */
export function hardenSession(ses: Session, allowedOrigins: string[]): void {
  const allowed = new Set(allowedOrigins)
  ses.webRequest.onBeforeRequest((details, callback) => {
    const url = new URL(details.url)
    const local = url.protocol === 'file:' || url.protocol === 'data:' || url.protocol === 'devtools:' || url.protocol === 'allemni-audio:'
    callback({ cancel: !(local || allowed.has(url.origin) || allowsClipRequest(details.url, details.resourceType, frameOrigins(details.frame))) })
  })
  ses.webRequest.onBeforeSendHeaders((details, callback) =>
    callback({ requestHeaders: clipFrameHeaders(details.url, details.resourceType, details.requestHeaders) }),
  )
  ses.setPermissionRequestHandler((_contents, permission, callback, details) =>
    callback(allowsPermission(permission, 'mediaTypes' in details ? (details.mediaTypes ?? []) : [])),
  )
  ses.setPermissionCheckHandler((_contents, permission, _origin, details) => allowsPermission(permission, [details.mediaType ?? '']))
}

/** A plan's source (an https URL the AI named, stored by main) opens in the browser; `isSource` checks it is one. */
export async function opensPlanSource(url: string, isSource: (url: string) => Promise<boolean>): Promise<boolean> {
  if (url.length > 500 || !URL.canParse(url) || new URL(url).protocol !== 'https:') return false
  return isSource(url)
}

/** Nothing navigates the app window or opens another: licence pages and a plan's sources open in the browser. */
export function hardenContents(wc: WebContents, o: { isPlanSource?: (url: string) => Promise<boolean> } = {}): void {
  wc.on('will-navigate', (event) => event.preventDefault())
  wc.setWindowOpenHandler(({ url }) => {
    if (opensExternally(url)) void shell.openExternal(url)
    else if (o.isPlanSource) {
      const isSource = o.isPlanSource
      void opensPlanSource(url, isSource).then((open) => (open ? shell.openExternal(url) : undefined), () => undefined)
    }
    return { action: 'deny' }
  })
}

/** The bundled renderer (file:// under out/renderer) or, in dev, the dev server origin. */
export function isTrustedUrl(url: string, devServerUrl: string | undefined): boolean {
  if (!URL.canParse(url)) return false
  const parsed = new URL(url)
  if (devServerUrl !== undefined) return parsed.origin === new URL(devServerUrl).origin
  return parsed.protocol === 'file:' && parsed.pathname.includes('/out/renderer/')
}
