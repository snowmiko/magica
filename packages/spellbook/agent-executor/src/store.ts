/**
 * Public surface of the session-ledger implementation.
 *
 * Record schema, directory resolution, the per-directory store, and process singletons are split
 * under `./ledger/`. This module keeps the historical import path and all exported names stable.
 *
 * @module dsh-magica-spellbook/agent/store
 */

export {
  SAFE_ID,
  STORE_SUBDIR,
  STORE_VERSION,
  recordFileName,
} from './ledger/schema.ts'
export type {
  SessionKind,
  SessionRecord,
  SessionRecordLoadError,
  SessionRecordModel,
} from './ledger/schema.ts'
export { resolveLegacyStoreDir, resolveStoreDir } from './ledger/locations.ts'
export { SessionRecordStore } from './ledger/record-store.ts'
export {
  deleteSessionRecord,
  getSessionRecord,
  getSessionStore,
  listSessionRecords,
  resetSessionStores,
} from './ledger/singletons.ts'
