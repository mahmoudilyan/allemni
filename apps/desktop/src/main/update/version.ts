/** A semantic version: "1.2.3", "v1.2.3" or "1.2.3-beta.1" (build metadata after "+" is ignored). */
export interface Version {
  major: number
  minor: number
  patch: number
  pre: string[]
}

const SEMVER = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/

export function parseVersion(text: string): Version | null {
  const m = SEMVER.exec(text.trim())
  if (!m) return null
  const [, major, minor, patch, pre] = m
  return { major: Number(major), minor: Number(minor), patch: Number(patch), pre: pre ? pre.split('.') : [] }
}

/** The version without a leading "v" or build metadata: "v1.2.0+abc" is "1.2.0". */
export function formatVersion(v: Version): string {
  return `${v.major}.${v.minor}.${v.patch}${v.pre.length ? `-${v.pre.join('.')}` : ''}`
}

const NUMERIC = /^\d+$/

function comparePre(a: string[], b: string[]): number {
  // A release is newer than any of its pre-releases.
  if (!a.length || !b.length) return Math.sign(b.length - a.length)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i]
    const y = b[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    if (x === y) continue
    const xn = NUMERIC.test(x)
    const yn = NUMERIC.test(y)
    if (xn && yn) return Math.sign(Number(x) - Number(y))
    // Numeric identifiers sort before alphanumeric ones.
    if (xn !== yn) return xn ? -1 : 1
    return x < y ? -1 : 1
  }
  return 0
}

/** Semver precedence: negative when `a` is older than `b`, 0 when equal, positive when newer. */
export function compareVersions(a: Version, b: Version): number {
  return Math.sign(a.major - b.major) || Math.sign(a.minor - b.minor) || Math.sign(a.patch - b.patch) || comparePre(a.pre, b.pre)
}

/** True when `candidate` (a tag such as "v1.2.0") is a newer version than `current`; false when either cannot be read. */
export function isNewer(candidate: string, current: string): boolean {
  const a = parseVersion(candidate)
  const b = parseVersion(current)
  return a !== null && b !== null && compareVersions(a, b) > 0
}
