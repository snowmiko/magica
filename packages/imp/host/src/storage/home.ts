/**
 * Local DSH home resolver for imp storage when no Cordis context is available.
 * Mirrors the toolkit contract: `$DSH_HOME` (trimmed) → `os.homedir()/.dsh`.
 */
import { homedir } from 'node:os'
import { join } from 'node:path'

export function userHome(): string {
  try {
    const home = homedir()
    if (typeof home === 'string' && home !== '') return home
  } catch {
    // fall through
  }
  throw new Error('cannot resolve the user home directory (os.homedir() failed); set DSH_HOME explicitly')
}

export function resolveDshHome(env: Record<string, string | undefined> = process.env): string {
  const configured = env['DSH_HOME']
  if (typeof configured === 'string' && configured.trim() !== '') return configured.trim()
  return join(userHome(), '.dsh')
}
