/**
 * Resolution of ledger directories through the host's `dshHomePath` function.
 */

import { join } from 'node:path'
import { STORE_SUBDIR } from './schema.ts'

type HomePathLookup = (...segments: string[]) => string

/** Look up an optional service through `ctx.get` first, then direct property access. */
function lookupService<T>(ctx: unknown, name: string): T | undefined {
  const holder = ctx as { get?: (key: string) => unknown; [key: string]: unknown }
  if (typeof holder.get === 'function') {
    try {
      const found = holder.get(name)
      if (found !== undefined && found !== null) return found as T
    } catch {
      // Fall through to direct property access.
    }
  }
  try {
    const found = holder[name]
    return found === undefined || found === null ? undefined : found as T
  } catch {
    return undefined
  }
}

/** Resolve the ledger directory, using the host's `dshHomePath` function and never reimplementing its precedence. */
export function resolveStoreDir(ctx: unknown, override?: string): string {
  if (override !== undefined && override !== '') return override
  const home = lookupService<HomePathLookup>(ctx, 'dshHomePath')
  if (typeof home === 'function') return join(home('storages', 'spellbook'), STORE_SUBDIR)
  throw new Error(
    'the session ledger requires ctx.dshHomePath (supplied by dsh-app-boot); '
      + 'outside a full dsh host, pass storeDir explicitly',
  )
}

/** Pre-rename location, consulted once so sessions created before the rename remain resumable. */
export function resolveLegacyStoreDir(ctx: unknown): string | null {
  const home = lookupService<HomePathLookup>(ctx, 'dshHomePath')
  if (typeof home !== 'function') return null
  return join(home('storages', 'magica'), STORE_SUBDIR)
}
