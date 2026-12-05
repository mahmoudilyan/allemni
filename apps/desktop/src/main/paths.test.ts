import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveDataDir, resolveMigrationsDir } from './paths'

describe('resolveDataDir', () => {
  it('ALLEMNI_DATA_DIR overrides userData', () => {
    expect(resolveDataDir({ ALLEMNI_DATA_DIR: '/tmp/e2e' }, '/u')).toBe('/tmp/e2e')
  })

  it('defaults to pglite under userData', () => {
    expect(resolveDataDir({}, '/u')).toBe(join('/u', 'pglite'))
  })
})

describe('resolveMigrationsDir', () => {
  it('packaged migrations resolve under resourcesPath', () => {
    expect(resolveMigrationsDir(true, '/App.app/Contents/Resources', '/repo/apps/desktop')).toBe(
      join('/App.app/Contents/Resources', 'migrations'),
    )
  })

  it('dev migrations resolve to the db package', () => {
    expect(resolveMigrationsDir(false, '/r', '/repo/apps/desktop')).toBe(join('/repo/apps/desktop', '../../packages/db/migrations'))
  })
})
