/**
 * Desktop exe copy logic (pure functions, easy to unit test).
 *
 * On load the host updates the desktop exe from the plugin package's `build/` when possible.
 * Copy failures are caught and logged by the caller; errors must never be thrown into the plugin fiber.
 * @module dsh-magica-pwa/desktop
 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** Desktop executable filename (matches Rust build.rs / build scripts). */
export const PWA_EXE_NAME = 'DeepSeek Harness Pwa.exe'

/** User home directory (Windows prefers USERPROFILE; matches the shell's settings path). */
export function userHomePath(): string {
  const profile = process.env.USERPROFILE
  return profile !== undefined && profile !== '' ? profile : homedir()
}

export type EnsureDesktopResult =
  | { status: 'copied'; targetPath: string }
  | { status: 'locked'; targetPath: string; error: string }
  | { status: 'missing-source'; sourcePath: string; targetPath: string }
  | { status: 'failed'; targetPath: string; error: string }

/** Target path for the desktop exe. */
export function desktopExePath(home: string): string {
  return join(home, 'Desktop', PWA_EXE_NAME)
}

/** Path to the exe shipped inside the plugin package. */
export function bundledExePath(packageRoot: string): string {
  return join(packageRoot, 'build', PWA_EXE_NAME)
}

const LOCKED_COPY_CODES = new Set(['EBUSY', 'EPERM', 'EACCES'])

function errorCode(error: unknown): string {
  return error !== null && typeof error === 'object' && 'code' in error ? String(error.code) : ''
}

/**
 * Copy the exe from the plugin package, overwriting an existing desktop copy when possible.
 * A running/locked target is returned as `locked` (caller ignores); other errors as `failed`.
 * Create the directory if needed; never throw.
 */
export function ensureDesktopExe(
  sourcePath: string,
  targetPath: string,
  copy: typeof copyFileSync = copyFileSync,
): EnsureDesktopResult {
  if (!existsSync(sourcePath)) return { status: 'missing-source', sourcePath, targetPath }
  const targetExists = existsSync(targetPath)
  try {
    mkdirSync(dirname(targetPath), { recursive: true })
    copy(sourcePath, targetPath)
    return { status: 'copied', targetPath }
  } catch (error) {
    const code = errorCode(error)
    const message = error instanceof Error ? error.message : String(error)
    if (targetExists && LOCKED_COPY_CODES.has(code)) {
      return { status: 'locked', targetPath, error: message }
    }
    return { status: 'failed', targetPath, error: message }
  }
}
