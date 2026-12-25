/**
 * DSH agent executor plugin: creates one executor and registers it into the
 * spellbook process-level registry. It never has a second executor instance.
 *
 * @module dsh-magica-agent-dsh
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@meiyukichan/dsh-magica-spellbook-contract'

import { createDshExecutor, type DshExecutorOptions } from './executor.ts'
import { AGENT_ALIASES, AGENT_ID } from './identity.ts'

export interface Config extends DshExecutorOptions { }

export const name = 'dsh-magica-agent-dsh'
export const inject = ['magicaAgentExecutors', 'magicaEventLog']

export function apply(ctx: Context, config: Config = {}): void {
  // A profile may load this package twice: once as a bundle row and once as an
  // explicitly installed one. The first apply owns the executor; the second is a
  // no-op instead of a duplicate-id failure.
  const registry = ctx.magicaAgentExecutors
  if (registry.has(AGENT_ID)) return

  const executor = createDshExecutor(ctx, config)
  const dispose = registry.register({
    descriptor: {
      ...executor.descriptor,
      id: AGENT_ID,
      aliases: [...AGENT_ALIASES],
    },
    source: AGENT_ID,
    executor,
  })
  ctx.effect(() => dispose, 'dsh-magica-agent-dsh: registry')
}

export { createDshExecutor, AGENT_ALIASES, AGENT_ID }
export type { DshExecutorOptions }
export * from './sessions/index.ts'
