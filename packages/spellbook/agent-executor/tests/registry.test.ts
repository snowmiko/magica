import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import {
  AgentRegistryError,
  type AgentExecutor,
  type AgentExecutorRegistryService,
} from '@meiyukichan/dsh-magica-spellbook-contract'
import AgentExecutorProvider from '../src/index.ts'

const DSH_ID = '@meiyukichan/dsh-magica-agent-dsh'

function executor(id: string, aliases?: readonly string[]): AgentExecutor {
  return {
    descriptor: { id, label: id, capabilities: {}, ...(aliases === undefined ? {} : { aliases }) },
  } as unknown as AgentExecutor
}

async function load(): Promise<{ root: Context; service: AgentExecutorRegistryService; dispose(): Promise<void> }> {
  const root = new Context()
  const fiber = await root.plugin(AgentExecutorProvider)
  const service = root.get('magicaAgentExecutors') as AgentExecutorRegistryService | undefined
  assert.ok(service)
  return { root, service, dispose: () => fiber.dispose() }
}

describe('AgentExecutor Registry service', () => {
  it('registers one executor and removes it on dispose', async () => {
    const { service, dispose } = await load()
    const one = executor(DSH_ID, ['dsh'])
    const remove = service.register({ descriptor: one.descriptor, source: 'test', executor: one })
    assert.equal(service.get(DSH_ID), one)
    assert.equal(service.getAgentExecutor('dsh'), one)
    assert.equal(service.idOf('dsh'), DSH_ID)
    remove()
    assert.throws(() => service.require(DSH_ID), AgentRegistryError)
    await dispose()
  })

  it('preserves duplicate id and alias errors', async () => {
    const { service, dispose } = await load()
    const one = executor('a', ['x'])
    service.register({ descriptor: one.descriptor, source: 'a', executor: one })
    assert.throws(
      () => service.register({ descriptor: one.descriptor, source: 'b', executor: executor('a') }),
      /already registered by a/,
    )
    assert.throws(
      () => service.register({ descriptor: executor('b', ['x']).descriptor, source: 'b', executor: executor('b') }),
      /alias "x".*already taken/,
    )
    await dispose()
  })

  it('supports alias resolution and fallback with the old error shape', async () => {
    const { service, dispose } = await load()
    const dsh = executor(DSH_ID, ['dsh'])
    service.register({ descriptor: dsh.descriptor, source: 'test', executor: dsh })
    const direct = service.ensureAgentExecutor('dsh')
    assert.equal(direct.actual, DSH_ID)
    assert.equal(direct.fellBack, false)
    const fallback = service.ensureAgentExecutor('claude', 'dsh')
    assert.equal(fallback.actual, DSH_ID)
    assert.equal(fallback.fellBack, true)
    assert.throws(() => service.ensureAgentExecutor('claude', 'nope'), /fallback "nope" is not registered either/)
    await dispose()
  })

  it('exposes an idempotent session store face', async () => {
    const { service, dispose } = await load()
    const store = service.store.getSessionStore('C:\\temp\\agent-store')
    assert.ok(store)
    assert.equal(store, service.store.getSessionStore('C:\\temp\\agent-store'))
    await dispose()
  })
})
