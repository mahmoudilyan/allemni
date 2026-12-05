import { describe, expect, it } from 'vitest'
import { compareVersions, formatVersion, isNewer, parseVersion, type Version } from './version'

const v = (text: string): Version => {
  const parsed = parseVersion(text)
  if (!parsed) throw new Error(`not a version: ${text}`)
  return parsed
}

describe('semver', () => {
  it('reads tags with or without a v, pre-releases and build metadata', () => {
    expect(parseVersion('v1.2.3')).toEqual({ major: 1, minor: 2, patch: 3, pre: [] })
    expect(parseVersion('1.2.3-beta.1')).toEqual({ major: 1, minor: 2, patch: 3, pre: ['beta', '1'] })
    expect(formatVersion(v('v10.0.1+build.7'))).toBe('10.0.1')
  })

  it.each(['', '1', '1.2', '1.2.3.4', 'v01.2.3', 'one.two.three', '1.2.3-', 'latest', 'vv1.2.3'])('refuses %j', (text) => {
    expect(parseVersion(text)).toBeNull()
  })

  it('compares numerically, not as text', () => {
    expect(compareVersions(v('1.10.0'), v('1.9.0'))).toBe(1)
    expect(compareVersions(v('2.0.0'), v('10.0.0'))).toBe(-1)
    expect(compareVersions(v('1.0.10'), v('1.0.9'))).toBe(1)
    expect(compareVersions(v('v1.2.3'), v('1.2.3'))).toBe(0)
  })

  it('orders pre-releases before their release, as semver does', () => {
    const order = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0']
    for (let i = 1; i < order.length; i++) {
      expect(compareVersions(v(order[i - 1] ?? ''), v(order[i] ?? ''))).toBe(-1)
      expect(compareVersions(v(order[i] ?? ''), v(order[i - 1] ?? ''))).toBe(1)
    }
  })

  it('isNewer: only a strictly later, readable version', () => {
    expect(isNewer('v1.0.1', '1.0.0')).toBe(true)
    expect(isNewer('v1.0.0', '1.0.0')).toBe(false)
    expect(isNewer('v0.9.9', '1.0.0')).toBe(false)
    expect(isNewer('v1.1.0-beta.1', '1.0.0')).toBe(true)
    expect(isNewer('v1.0.0-rc.1', '1.0.0')).toBe(false)
    expect(isNewer('nightly', '1.0.0')).toBe(false)
    expect(isNewer('v2.0.0', 'unknown')).toBe(false)
  })
})
