/**
 * Home-directory resolution shared by toolkit consumers.
 *
 * The resolver never returns a relative path: the DSH home is always trimmed `$DSH_HOME` or
 * `os.homedir()/.dsh`. In a full host the Cordis `dshHomePath` service remains the primary source;
 * these helpers cover contexts without a `ctx` (plain utilities, tests, CLIs).
 */

import { homedir } from 'node:os'
import { join } from 'node:path'

/** Stateless resolver for user and DSH home locations. */
export class HomeDirectory {
  /** User home directory; throws a descriptive error when `os.homedir()` yields nothing. */
  userHome(): string {
    try {
      const home = homedir()
      if (typeof home === 'string' && home !== '') return home
    } catch {
      // Fall through to the explicit error below.
    }
    throw new Error(
      'unable to determine the user home directory (os.homedir() returned no value); export DSH_HOME to choose a location',
    )
  }

  /**
   * Resolve the DSH home: trimmed `$DSH_HOME` first, otherwise `os.homedir()/.dsh`.
   * Accepting an explicit environment map keeps tests off `process.env`.
   */
  resolve(env: Record<string, string | undefined> = process.env): string {
    const configured = env['DSH_HOME']
    if (typeof configured === 'string' && configured.trim() !== '') return configured.trim()
    return join(this.userHome(), '.dsh')
  }

  /** Join segments below the DSH home; omitting them returns the home itself. */
  path(...segments: string[]): string {
    const base = this.resolve()
    return segments.length === 0 ? base : join(base, ...segments)
  }
}

export const platformHome = new HomeDirectory()

/** Convenience wrapper for the platform home directory. */
export function userHome(): string {
  return platformHome.userHome()
}

/** Convenience wrapper for DSH-home resolution. */
export function resolveDshHome(env: Record<string, string | undefined> = process.env): string {
  return platformHome.resolve(env)
}

/** Convenience wrapper for joining segments below the DSH home. */
export function dshHomePath(...segments: string[]): string {
  return platformHome.path(...segments)
}
