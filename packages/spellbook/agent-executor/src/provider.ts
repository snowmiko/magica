/**
 * Cordis provider that registers the agent-executor registry and its session ledger service
 * (`ctx.magicaAgentExecutors`). No lazy provide on the root context.
 */

import type { Context } from '@deepseek-ai/cordis'
import {
  AgentExecutorRegistryService,
  AgentRegistryError,
  type AgentDescriptor,
  type AgentExecutor,
  type AgentExecutorStore,
  type AgentId,
  type AgentRegistration,
  type AgentResolution,
} from '@meiyukichan/dsh-magica-spellbook-contract'
import { AgentExecutorRegistry } from './registry.ts'
import {
  deleteSessionRecord as deleteSessionRecordImpl,
  getSessionRecord as getSessionRecordImpl,
  getSessionStore as getSessionStoreImpl,
  listSessionRecords as listSessionRecordsImpl,
  recordFileName as recordFileNameImpl,
  resetSessionStores,
  resolveLegacyStoreDir as resolveLegacyStoreDirImpl,
  resolveStoreDir as resolveStoreDirImpl,
} from './store.ts'

export default class AgentExecutorProvider extends AgentExecutorRegistryService {
  private readonly scope: Context
  private readonly executors = new AgentExecutorRegistry()

  readonly store: AgentExecutorStore

  constructor(ctx: Context) {
    super(ctx)
    this.scope = ctx
    this.store = {
      resolveStoreDir: override => resolveStoreDirImpl(this.scope, override),
      resolveLegacyStoreDir: () => resolveLegacyStoreDirImpl(this.scope),
      recordFileName: recordFileNameImpl,
      getSessionStore: override => getSessionStoreImpl(this.scope, override),
      getSessionRecord: (sessionId, override) => getSessionRecordImpl(this.scope, sessionId, override),
      listSessionRecords: override => listSessionRecordsImpl(this.scope, override),
      deleteSessionRecord: (sessionId, override) =>
        deleteSessionRecordImpl(this.scope, sessionId, override),
      resetSessionStores,
    }
  }

  register(registration: AgentRegistration): () => void {
    return this.executors.register(registration)
  }

  idOf(idOrAlias: AgentId): AgentId | undefined {
    return this.executors.idOf(idOrAlias)
  }

  has(idOrAlias: AgentId): boolean {
    return this.executors.has(idOrAlias)
  }

  list(): readonly AgentDescriptor[] {
    return this.executors.list()
  }

  get(idOrAlias: AgentId): AgentExecutor | undefined {
    return this.executors.get(idOrAlias)
  }

  require(idOrAlias: AgentId): AgentExecutor {
    return this.executors.require(idOrAlias)
  }

  ensure(requested: AgentId, fallback?: AgentId): AgentResolution {
    const exact = this.executors.get(requested)
    if (exact !== undefined) {
      return { requested, actual: this.executors.idOf(requested) ?? requested, executor: exact, fellBack: false }
    }
    if (fallback !== undefined) {
      const alternative = this.executors.get(fallback)
      if (alternative !== undefined) {
        return {
          requested,
          actual: this.executors.idOf(fallback) ?? fallback,
          executor: alternative,
          fellBack: true,
        }
      }
    }
    const knownIds = this.executors.list().map(entry => entry.id).join(', ')
    const fallbackNote = fallback === undefined ? '' : `; fallback "${fallback}" is not registered either`
    throw new AgentRegistryError(
      `agent "${requested}" is not registered; installed agents: ${knownIds === '' ? '(none)' : knownIds}${fallbackNote}`,
    )
  }
}
