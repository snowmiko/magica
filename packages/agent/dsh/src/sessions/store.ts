/**
 * Agent-dsh view of the shared session ledger.
 *
 * The old SDK re-exported the registry package's store directly. In the service
 * architecture the ledger is the `store` face of `ctx.magicaAgentExecutors`; these
 * wrappers keep the old session-module function signatures.
 *
 * @module @meiyukichan/dsh-magica-agent-dsh/sessions/store
 */

import type {
  AgentExecutorRegistryService,
  AgentExecutorStore,
  SessionRecord,
  SessionRecordLoadError,
  SessionRecordModel,
  SessionRecordStore,
  SessionKind,
} from '@meiyukichan/dsh-magica-spellbook-contract'
import { serviceOf } from '../shared/dsh.ts'

export {
  SAFE_ID,
  STORE_SUBDIR,
  STORE_VERSION,
} from '@meiyukichan/dsh-magica-spellbook-contract'

export type {
  SessionKind,
  SessionRecord,
  SessionRecordLoadError,
  SessionRecordModel,
  SessionRecordStore,
}

function executorService(ctx: unknown): AgentExecutorRegistryService | undefined {
  return serviceOf<AgentExecutorRegistryService>(ctx, 'magicaAgentExecutors')
}

function storeOf(ctx: unknown): AgentExecutorStore | undefined {
  return executorService(ctx)?.store
}

export function resolveStoreDir(ctx: unknown, override?: string): string {
  const store = storeOf(ctx)
  if (store === undefined) {
    throw new Error('agent-dsh: ctx.magicaAgentExecutors.store is not available; install agent-executor first')
  }
  return store.resolveStoreDir(override)
}

export function resolveLegacyStoreDir(ctx: unknown): string | null {
  return storeOf(ctx)?.resolveLegacyStoreDir() ?? null
}

export function recordFileName(sessionId: string): string {
  if (!/^[A-Za-z0-9._-]{1,200}$/.test(sessionId)) {
    throw new Error(
      `session id "${sessionId}" is not usable as a store file name `
        + '(allowed: A-Z a-z 0-9 . _ -, length 1-200)',
    )
  }
  return `${sessionId}.json`
}

export function getSessionStore(ctx: unknown, override?: string): SessionRecordStore | null {
  return storeOf(ctx)?.getSessionStore(override) ?? null
}

export function getSessionRecord(ctx: unknown, sessionId: string, override?: string): SessionRecord | null {
  return storeOf(ctx)?.getSessionRecord(sessionId, override) ?? null
}

export function listSessionRecords(ctx: unknown, override?: string): SessionRecord[] {
  return storeOf(ctx)?.listSessionRecords(override) ?? []
}

export function deleteSessionRecord(ctx: unknown, sessionId: string, override?: string): boolean {
  return storeOf(ctx)?.deleteSessionRecord(sessionId, override) ?? false
}

export function resetSessionStores(): void {
  // The provider owns the process-wide singleton map; consumers need no reset hook.
}
