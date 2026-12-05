import { chmod, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findClaudeCode, isExecutableFile, knownClaudePaths, loginShellPath, type ClaudeCodeProbe } from './claude-code'

const HOME = '/Users/me'

function probe(executables: string[], path: string | null | Error = null): ClaudeCodeProbe & { asked: string[] } {
  const asked: string[] = []
  return {
    asked,
    home: HOME,
    loginPath: async () => {
      if (path instanceof Error) throw path
      return path
    },
    isExecutable: (p) => {
      asked.push(p)
      return executables.includes(p)
    },
  }
}

describe('findClaudeCode', () => {
  it('finds claude where the installers put it without asking the shell', async () => {
    let asked = false
    const p = { ...probe(['/Users/me/.claude/local/claude', '/Users/me/.npm-global/bin/claude']), loginPath: async () => ((asked = true), '/Users/me/.npm-global/bin') }
    expect(await findClaudeCode(p)).toBe('/Users/me/.claude/local/claude')
    expect(asked).toBe(false)
  })

  it('otherwise finds claude on the login shell PATH (npm, nvm and other prefixes)', async () => {
    const p = probe(['/Users/me/.npm-global/bin/claude'], '/usr/bin:/Users/me/.npm-global/bin')
    expect(await findClaudeCode(p)).toBe('/Users/me/.npm-global/bin/claude')
    expect(await findClaudeCode(probe([], new Error('shell timed out')))).toBeNull()
    expect(knownClaudePaths(HOME)).toEqual([
      '/Users/me/.local/bin/claude',
      '/Users/me/.claude/local/claude',
      '/opt/homebrew/bin/claude',
      '/usr/local/bin/claude',
    ])
  })

  it('is null when there is no claude, and ignores relative PATH entries', async () => {
    const p = probe([], '.:bin:/usr/bin')
    expect(await findClaudeCode(p)).toBeNull()
    expect(p.asked).not.toContain('claude')
    expect(p.asked).not.toContain('bin/claude')
  })
})

describe('the system probe', () => {
  it('isExecutableFile is true only for an executable file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'allemni-claude-'))
    const file = join(dir, 'claude')
    await writeFile(file, '#!/bin/sh\n')
    expect(isExecutableFile(file)).toBe(false)
    await chmod(file, 0o755)
    expect(isExecutableFile(file)).toBe(true)
    expect(isExecutableFile(dir)).toBe(false)
    expect(isExecutableFile(join(dir, 'missing'))).toBe(false)
  })

  it('loginShellPath reads the PATH between the markers, past anything the shell prints', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'allemni-shell-'))
    const shell = join(dir, 'shell')
    // A stand-in shell: prints a banner, then runs the command it was given with PATH set.
    await writeFile(shell, '#!/bin/sh\necho "Welcome back"\nPATH=/a/bin:/b/bin\nexport PATH\nshift\n/bin/sh -c "$1"\n')
    await chmod(shell, 0o755)
    expect(await loginShellPath(shell)).toBe('/a/bin:/b/bin')
    expect(await loginShellPath(join(dir, 'no-such-shell'))).toBeNull()
  })

  it('loginShellPath gives up after its timeout, even when the shell hangs', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'allemni-shell-'))
    const shell = join(dir, 'shell')
    await writeFile(shell, '#!/bin/sh\nsleep 30\n')
    await chmod(shell, 0o755)
    const started = Date.now()
    expect(await loginShellPath(shell, 200)).toBeNull()
    expect(Date.now() - started).toBeLessThan(5000)
  })
})
