/**
 * Lazy loader for the optional `undici` dependency.
 *
 * The require call must stay deferred until first use: the package declaration prepares the
 * dependency, but a missing optional module should not break plugin startup. The built artifact
 * keeps `undici` external.
 */

import { createRequire } from 'node:module'

export type UndiciNamespace = typeof import('undici')

let cached: UndiciNamespace | null | undefined

/** Load undici once; throws a stable diagnostic when the module cannot be resolved. */
export function loadUndici(): UndiciNamespace {
  if (cached !== undefined) {
    if (cached === null) throw new Error('madoka-toolkit: the optional "undici" module is unavailable')
    return cached
  }
  try {
    const nodeRequire = createRequire(import.meta.url)
    cached = nodeRequire('undici') as UndiciNamespace
    return cached
  } catch {
    cached = null
    throw new Error('madoka-toolkit: the optional "undici" module is unavailable')
  }
}
