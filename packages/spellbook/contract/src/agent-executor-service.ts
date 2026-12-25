/**
 * Service definition for the agent-executor registry and its session ledger.
 *
 * One provider exposes both faces through `ctx.magicaAgentExecutors`: the
 * registry operations and a `store` object that carries the session-ledger
 * helpers from the pre-split SDK.
 *
 * @module @meiyukichan/dsh-magica-spellbook-contract/agent-executor-service
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import type {
  AgentAlias,
  AgentDescriptor,
  AgentExecutor,
  AgentId,
  AgentRegistration,
  AgentResolution,
} from './agent-executor.ts'

export const AGENT_EXECUTORS_SERVICE = 'magicaAgentExecutors'

/** Error raised when a registry operation violates its invariants. */
export class AgentRegistryError extends Error {
  readonly code = 'agent_registry'

  constructor(message: string) {
    super(message)
    this.name = 'AgentRegistryError'
  }
}

// ── Session ledger types ───────────────────────────────────────

export const STORE_VERSION = 2
export const STORE_SUBDIR = 'sessions'
export const SAFE_ID = /^[A-Za-z0-9._-]{1,200}$/

export type SessionKind = 'ephemeral' | 'workspace'

export interface SessionRecordModel {
  provider: string
  model: string
  reasoningEffort?: string
}

export interface SessionRecord {
  version: number
  sessionId: string
  kind: SessionKind
  createdAt: number
  updatedAt: number
  model?: SessionRecordModel
  permission?: string
  cwd?: string
  workspaceId?: string
  workspacePath?: string
  agentPresetId?: string
  title?: string
  customSetup?: boolean
  agent?: string
  requestedAgent?: string
  agentFallback?: boolean
}

export interface SessionRecordLoadError {
  path: string
  message: string
}

/** Public shape of a session record store; the contract carries only the interface. */
export interface SessionRecordStore {
  readonly sessionsDir: string
  readonly loadErrors: readonly SessionRecordLoadError[]
  get(sessionId: string): SessionRecord | null
  list(): SessionRecord[]
  put(input: Omit<SessionRecord, 'version' | 'updatedAt'> & { updatedAt?: number }): SessionRecord
  remove(sessionId: string): boolean
}

/** Session-ledger operations grouped for consumption through the registry service. */
export interface AgentExecutorStore {
  resolveStoreDir(override?: string): string
  resolveLegacyStoreDir(): string | null
  recordFileName(sessionId: string): string
  getSessionStore(override?: string): SessionRecordStore | null
  getSessionRecord(sessionId: string, override?: string): SessionRecord | null
  listSessionRecords(override?: string): SessionRecord[]
  deleteSessionRecord(sessionId: string, override?: string): boolean
  resetSessionStores(): void
}

/**
 * AgentExecutor registry + ledger service (`ctx.magicaAgentExecutors`).
 *
 * This is a real Cordis service, not a module-level registry. The provider owns
 * its map and ledger singletons; consumers register executors and must dispose
 * registrations with their own `ctx.effect`.
 */
export abstract class AgentExecutorRegistryService extends Service {
  constructor(ctx: Context) {
    super(ctx, AGENT_EXECUTORS_SERVICE)
  }

  abstract readonly store: AgentExecutorStore

  abstract register(registration: AgentRegistration): () => void
  abstract idOf(idOrAlias: AgentId): AgentId | undefined
  abstract has(idOrAlias: AgentId): boolean
  abstract list(): readonly AgentDescriptor[]
  abstract get(idOrAlias: AgentId): AgentExecutor | undefined
  abstract require(idOrAlias: AgentId): AgentExecutor
  abstract ensure(requested: AgentId, fallback?: AgentId): AgentResolution

  /** Source-compatible helper names kept alongside the canonical registry methods. */
  registerAgentExecutor(registration: AgentRegistration): () => void {
    return this.register(registration)
  }

  getAgentExecutor(idOrAlias: AgentId): AgentExecutor {
    return this.require(idOrAlias)
  }

  ensureAgentExecutor(requested: AgentId, fallback?: AgentId): AgentResolution {
    return this.ensure(requested, fallback)
  }

  listAgentExecutors(): readonly AgentDescriptor[] {
    return this.list()
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    magicaAgentExecutors: AgentExecutorRegistryService
  }
}
