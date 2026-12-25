/**
 * Process-level session-ledger singletons and convenience operations.
 */

import { resolveLegacyStoreDir, resolveStoreDir } from './locations.ts'
import { SessionRecordStore } from './record-store.ts'
import type { SessionRecord } from './schema.ts'

const storeCache = new Map<string, SessionRecordStore>()

/** Ledger singleton for a directory; `null` when the directory cannot be resolved (degrades, never throws). */
export function getSessionStore(ctx: unknown, override?: string): SessionRecordStore | null {
  let dir: string
  try {
    dir = resolveStoreDir(ctx, override)
  } catch {
    return null
  }
  let store = storeCache.get(dir)
  if (store === undefined) {
    const legacy = override === undefined ? resolveLegacyStoreDir(ctx) : null
    store = new SessionRecordStore(dir, legacy === null ? [] : [legacy])
    storeCache.set(dir, store)
  }
  return store
}

/** Read one ledger record; `null` when the ledger is unavailable. */
export function getSessionRecord(
  ctx: unknown,
  sessionId: string,
  override?: string,
): SessionRecord | null {
  return getSessionStore(ctx, override)?.get(sessionId) ?? null
}

/** Read every ledger record; empty when the ledger is unavailable. */
export function listSessionRecords(ctx: unknown, override?: string): SessionRecord[] {
  return getSessionStore(ctx, override)?.list() ?? []
}

/** Delete one ledger record; `false` when the ledger is unavailable. */
export function deleteSessionRecord(
  ctx: unknown,
  sessionId: string,
  override?: string,
): boolean {
  return getSessionStore(ctx, override)?.remove(sessionId) ?? false
}

/** Forget the in-process singletons (tests, or after external file changes). */
export function resetSessionStores(): void {
  storeCache.clear()
}
