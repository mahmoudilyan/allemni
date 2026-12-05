import { execFile } from 'node:child_process'

export type RunResult = { stdout: string; stderr: string; code: number }

/** Runs an external program. Implementations never use a shell; `args` reach the program verbatim. */
export type Runner = (cmd: string, args: string[], opts: { timeoutMs: number; input?: string }) => Promise<RunResult>

/** A run that could not start, timed out or died on a signal has no exit code; it reports -1. */
export const execRunner: Runner = (cmd, args, { timeoutMs, input }) =>
  new Promise((resolve) => {
    const child = execFile(
      cmd,
      args,
      { shell: false, timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' },
      (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === 'number' ? error.code : -1
        resolve({ stdout, stderr, code })
      },
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end(input)
  })
