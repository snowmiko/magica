/**
 * Namespace validation and default root resolution for diagnostic loggers.
 */

import { join } from 'node:path'
import { resolveUserHome } from './redact.ts'

/** The namespace must be exactly one path segment; otherwise `logs/<name>` would turn into nested directories. */
export function assertSingleSegment(pluginName: string): void {
  if (pluginName === '' || /[/\\]/.test(pluginName) || pluginName === '.' || pluginName === '..') {
    throw new Error(
      `logger namespace must be exactly one path segment (received ${JSON.stringify(pluginName)}); `
        + 'pass the plugin package name and distinguish events by their `event` field',
    )
  }
}

/** Standalone default root: `$DSH_HOME/logs/<pluginName>`, or `~/.dsh/logs/<pluginName>` when unset. */
export function resolveDefaultRoot(pluginName: string): string {
  const configured = process.env['DSH_HOME']
  const home = typeof configured === 'string' && configured.trim() !== ''
    ? configured.trim()
    : join(resolveUserHome(), '.dsh')
  return join(home, 'logs', pluginName)
}
