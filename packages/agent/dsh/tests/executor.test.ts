import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import type { AgentExecutorRegistryService } from '@meiyukichan/dsh-magica-spellbook-contract'
import AgentExecutorProvider from '@meiyukichan/dsh-magica-agent-executor'
import { apply } from '../src/index.ts'
import { AGENT_ALIASES, AGENT_ID } from '../src/identity.ts'

async function setup(): Promise<{
  root: Context
  registry: AgentExecutorRegistryService
  dispose(): Promise<void>
}> {
  const root = new Context()
  const fiber = await root.plugin(AgentExecutorProvider)
  const registry = root.get('magicaAgentExecutors') as AgentExecutorRegistryService | undefined
  assert.ok(registry)
  return { root, registry, dispose: () => fiber.dispose() }
}

describe('dsh executor registration', () => {
  it('registers itself under its own id and aliases', async () => {
    const { root, registry, dispose } = await setup()
    apply(root, {})
    assert.deepEqual(registry.list().map(item => item.id), [AGENT_ID])
    assert.deepEqual(registry.list()[0]?.aliases, [...AGENT_ALIASES])
    assert.equal(registry.require(AGENT_ID).descriptor.label, 'DSH')
    assert.equal(registry.require('dsh'), registry.require(AGENT_ID))
    await dispose()
  })

  it('double-loading the bundle keeps one executor instead of throwing', async () => {
    const { root, registry, dispose } = await setup()
    apply(root, {})
    const first = registry.require(AGENT_ID)
    apply(root, {})
    assert.equal(registry.require(AGENT_ID), first)
    await dispose()
  })
})
