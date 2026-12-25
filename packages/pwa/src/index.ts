/**
 * Host-side entry: self-healing desktop exe copy.
 *
 * Desktop configuration now lives inside the PWA shell itself; this plugin only keeps the
 * bundled exe available on the user's desktop. The plugin name matches `name` in package.json
 * (the loader uses it to locate the package).
 * @module dsh-magica-pwa
 */
import { fileURLToPath } from 'node:url'

import type { Context } from '@deepseek-ai/cordis'

import { bundledExePath, desktopExePath, ensureDesktopExe, userHomePath } from './desktop.ts'
import { createPwaLogger, type PwaLogger } from './log.ts'

/** Plugin name (matches package.json's name). */
export const name = '@meiyukichan/dsh-magica-pwa'

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Ensure the desktop exe on load (synchronous cold-path I/O; all failures are logged, never thrown). */
function installDesktopExe(eventLog: PwaLogger): void {
  try {
    const packageRoot = fileURLToPath(new URL('..', import.meta.url))
    const source = bundledExePath(packageRoot)
    const target = desktopExePath(userHomePath())
    const result = ensureDesktopExe(source, target)
    if (result.status === 'copied') eventLog('info', 'desktop-exe-copied', result.targetPath)
    else if (result.status === 'locked') eventLog('info', 'desktop-exe-locked', result.targetPath)
    else if (result.status === 'missing-source') eventLog('warn', 'desktop-exe-source-missing', result.sourcePath)
    else if (result.status === 'failed') eventLog('warn', 'desktop-exe-copy-failed', result.error)
  } catch (error) {
    eventLog('warn', 'desktop-exe-copy-failed', errorText(error))
  }
}

/** Plugin entry (this package provides no service). */
export function apply(ctx: Context, _config: unknown = undefined): void {
  installDesktopExe(createPwaLogger(ctx))
}
