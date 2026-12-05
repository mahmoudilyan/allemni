import { join } from 'node:path'

export function resolveDataDir(env: NodeJS.ProcessEnv, userData: string): string {
  return env['ALLEMNI_DATA_DIR'] ?? join(userData, 'pglite')
}

/** Packaged builds ship migrations as an extra resource; dev reads them from the db package. */
export function resolveMigrationsDir(isPackaged: boolean, resourcesPath: string, appRoot: string): string {
  return isPackaged ? join(resourcesPath, 'migrations') : join(appRoot, '../../packages/db/migrations')
}
