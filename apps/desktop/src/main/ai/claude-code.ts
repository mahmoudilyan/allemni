import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

/**
 * Finds the learner's own Claude Code CLI (`claude`). Allemni only runs it: it never signs in for the learner and
 * never reads, copies or stores what `claude` keeps for its sign-in.
 */
export interface ClaudeCodeProbe {
  home: string
  /** PATH as the learner's login shell sets it; null when the shell could not be asked. */
  loginPath(): Promise<string | null>
  isExecutable(path: string): boolean
}

/** Where the Claude Code installers put `claude`, for a PATH the login shell did not give us. */
export function knownClaudePaths(home: string): string[] {
  return [join(home, '.local/bin/claude'), join(home, '.claude/local/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude']
}

/**
 * The installers' own places first: asking an interactive login shell can take seconds with a heavy shell setup.
 * Only when `claude` is not there is the login shell's PATH searched (npm, nvm, other prefixes).
 */
export async function findClaudeCode(p: ClaudeCodeProbe): Promise<string | null> {
  const known = knownClaudePaths(p.home).find((c) => p.isExecutable(c))
  if (known) return known
  const path = await p.loginPath().catch(() => null)
  const dirs = (path ?? '').split(':').filter((d) => d !== '' && isAbsolute(d))
  return [...new Set(dirs.map((d) => join(d, 'claude')))].find((c) => p.isExecutable(c)) ?? null
}

const MARK = '__ALLEMNI_PATH__'

/**
 * Asks the learner's login shell for its PATH, as a terminal would set it. An app opened from the Dock gets only the
 * system PATH, so `claude` installed by npm, Homebrew or the installer would be missed. The markers skip whatever the
 * shell's startup files print. An interactive login shell reads every startup file (nvm often sets PATH in .zshrc);
 * when it fails or is too slow, a plain login shell (.zprofile, where Homebrew sets PATH) is asked instead.
 */
export async function loginShellPath(shell = process.env['SHELL'] || '/bin/zsh', timeoutMs = 5000): Promise<string | null> {
  return (await askShell(shell, '-ilc', timeoutMs)) ?? (await askShell(shell, '-lc', timeoutMs))
}

function askShell(shell: string, flags: '-ilc' | '-lc', timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    let out = ''
    let settled = false
    // Its own process group, so a timeout also stops whatever the startup files left running.
    const child = spawn(shell, [flags, `printf '${MARK}%s${MARK}' "$PATH"`], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] })
    const finish = (path: string | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (child.pid !== undefined && child.exitCode === null) {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {
          // Already gone.
        }
      }
      resolve(path)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      out += chunk
      // Done as soon as the PATH is printed, without waiting for the shell to wind down.
      const match = new RegExp(`${MARK}(.*?)${MARK}`, 's').exec(out)
      if (match) finish(match[1] ?? null)
    })
    child.on('error', () => finish(null))
    child.on('close', () => finish(null))
  })
}

export function isExecutableFile(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return statSync(path).isFile()
  } catch {
    return false
  }
}

export function systemClaudeCodeProbe(home: string): ClaudeCodeProbe {
  return { home, loginPath: () => loginShellPath(), isExecutable: isExecutableFile }
}
