/**
 * Narrow agent-registry probes used by the assembly layer.
 *
 * @module dsh-magica-castboard/host/assembly/agent-registry
 */
import type { AgentDescriptor, AgentExecutor, AgentResolution } from '@meiyukichan/dsh-magica-spellbook-contract'

export interface AgentExecutorRegistry {
  list(): readonly AgentDescriptor[]
  get(id: string): AgentExecutor | undefined
  require(id: string): AgentExecutor
  ensure(requested: string, fallback?: string): AgentResolution
}

interface RegistryHost {
  get?: (name: string) => unknown
  magicaAgentExecutors?: AgentExecutorRegistry
}

export function agentRegistryOf(ctx: unknown): AgentExecutorRegistry | undefined {
  const host = ctx as (RegistryHost & { magicaAgentExecutors?: AgentExecutorRegistry }) | undefined
  if (host === undefined) return undefined
  return host.magicaAgentExecutors
    ?? (host.get?.('magicaAgentExecutors') as AgentExecutorRegistry | undefined)
}

/** Registered executors; a bare context (tests, secondary path) has no registry root. */
export function listAgentsSafely(ctx: unknown): readonly AgentDescriptor[] {
  return agentRegistryOf(ctx)?.list() ?? []
}

/** This instance's own executor alias: the first registered executor's short name. */
export function localAgentAlias(ctx: unknown): string | undefined {
  const first = listAgentsSafely(ctx)[0]
  return first === undefined ? undefined : first.aliases?.[0] ?? first.id
}
