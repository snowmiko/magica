/**
 * In-process catalog of agent executors.
 *
 * The catalog stores executor references supplied by agent plugins and never constructs an
 * executor itself. Registration is keyed by the descriptor's canonical id; aliases form a
 * secondary index that must stay unique across ids.
 *
 * @module dsh-magica-spellbook/agent/registry
 */
import {
  AgentRegistryError,
  type AgentAlias,
  type AgentDescriptor,
  type AgentExecutor,
  type AgentId,
  type AgentRegistration,
} from '@meiyukichan/dsh-magica-spellbook-contract'

/** Alias → canonical id index with explicit ownership so stale disposers cannot unbind a newer owner. */
class AliasIndex {
  private readonly owners = new Map<AgentAlias, AgentId>()

  find(alias: AgentAlias): AgentId | undefined {
    return this.owners.get(alias)
  }

  bind(alias: AgentAlias, id: AgentId): void {
    this.owners.set(alias, id)
  }

  unbind(alias: AgentAlias, id: AgentId): void {
    if (this.owners.get(alias) === id) this.owners.delete(alias)
  }
}

function normalizeAliases(aliases: readonly AgentAlias[] | undefined): AgentAlias[] {
  return (aliases ?? []).map(alias => alias.trim()).filter(alias => alias !== '')
}

export class AgentExecutorRegistry {
  private readonly registrations = new Map<AgentId, AgentRegistration>()
  private readonly aliases = new AliasIndex()

  register(registration: AgentRegistration): () => void {
    const { descriptor, source } = registration
    const id = descriptor.id.trim()
    if (id === '') throw new AgentRegistryError('agent descriptor must carry a non-empty id')
    const occupant = this.registrations.get(id)
    if (occupant !== undefined) {
      throw new AgentRegistryError(
        `agent "${id}" is already registered by ${occupant.source}`,
      )
    }
    const claimed = normalizeAliases(descriptor.aliases)
    for (const alias of claimed) {
      const otherId = this.aliases.find(alias)
      if (otherId !== undefined || this.registrations.has(alias)) {
        throw new AgentRegistryError(
          `agent alias "${alias}" (from "${id}") is already taken by ${otherId ?? alias}`,
        )
      }
    }
    this.registrations.set(id, registration)
    for (const alias of claimed) this.aliases.bind(alias, id)
    let released = false
    return () => {
      if (released) return
      released = true
      if (this.registrations.get(id) === registration) {
        this.registrations.delete(id)
        for (const alias of claimed) this.aliases.unbind(alias, id)
      }
    }
  }

  /** Canonical id for an id-or-alias (`undefined` when unknown). */
  idOf(idOrAlias: AgentId): AgentId | undefined {
    if (this.registrations.has(idOrAlias)) return idOrAlias
    return this.aliases.find(idOrAlias)
  }

  has(idOrAlias: AgentId): boolean {
    return this.idOf(idOrAlias) !== undefined
  }

  list(): readonly AgentDescriptor[] {
    return [...this.registrations.values()].map(entry => entry.descriptor)
  }

  get(idOrAlias: AgentId): AgentExecutor | undefined {
    const id = this.idOf(idOrAlias)
    return id === undefined ? undefined : this.registrations.get(id)?.executor
  }

  require(idOrAlias: AgentId): AgentExecutor {
    const executor = this.get(idOrAlias)
    if (executor === undefined) {
      const installed = this.list()
        .map(entry => (entry.aliases === undefined || entry.aliases.length === 0
          ? entry.id
          : `${entry.id} (${entry.aliases.join(', ')})`))
        .join(', ')
      throw new AgentRegistryError(
        `agent "${idOrAlias}" is not registered; installed agents: ${installed === '' ? '(none)' : installed}`,
      )
    }
    return executor
  }
}
