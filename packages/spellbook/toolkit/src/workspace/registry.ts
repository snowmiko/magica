/**
 * Optional workspace-registry lookup.
 */

import type { Context } from '@deepseek-ai/cordis'
import type { DshWorkspaceRegistryLike } from '@meiyukichan/dsh-magica-spellbook-contract'

/** Look up an optional service through `ctx.get` first, then direct property access on older test hosts. */
function lookupService<T>(ctx: unknown, name: string): T | undefined {
  const holder = ctx as { get?: (key: string) => unknown; [key: string]: unknown }
  if (typeof holder.get === 'function') {
    try {
      const found = holder.get(name)
      if (found !== undefined && found !== null) return found as T
    } catch {
      // Not registered here: try property access instead.
    }
  }
  try {
    const found = holder[name]
    return found === undefined || found === null ? undefined : (found as T)
  } catch {
    return undefined
  }
}

/** Return the optional workspace registry without declaring a hard dependency. */
export function getWorkspaceRegistry(ctx: Context): DshWorkspaceRegistryLike | undefined {
  return lookupService<DshWorkspaceRegistryLike>(ctx, 'workspaceRegistry')
}
