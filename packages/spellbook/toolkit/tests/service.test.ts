import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import type {
  DshWorkspaceLike,
  DshWorkspaceRegistryLike,
  ToolkitService,
} from '@meiyukichan/dsh-magica-spellbook-contract'
import { describe, it } from 'node:test'
import ToolkitProvider from '../src/index.ts'

const OLD_TOOLKIT_METHODS = [
  'userHome',
  'resolveDshHome',
  'dshHomePath',
  'sendResponse',
  'sendJson',
  'sendText',
  'sendMethodNotAllowed',
  'sameOrigin',
  'readJsonBody',
  'queryOf',
  'jsonRoute',
  'createJsonRouter',
  'isTrustedInbound',
  'isLoopbackHost',
  'isTrustedHost',
  'createProxyFetch',
  'createLimitedFetch',
  'getWorkspaceRegistry',
  'normalizeProjectPath',
  'findWorkspace',
  'ensureWorkspace',
  'createWorkspace',
] as const

async function loadToolkit(): Promise<{ root: Context; service: ToolkitService; dispose(): Promise<void> }> {
  const root = new Context()
  const fiber = await root.plugin(ToolkitProvider)
  const service = root.get('magicaToolkit') as ToolkitService | undefined
  assert.ok(service)
  return { root, service, dispose: () => fiber.dispose() }
}

describe('toolkit Service Provider', () => {
  it('provides every old toolkit function through ctx.magicaToolkit', async () => {
    const { service, dispose } = await loadToolkit()
    for (const name of OLD_TOOLKIT_METHODS) {
      assert.equal(typeof service[name], 'function', `${name} must remain on ctx.magicaToolkit`)
    }
    const handle = service.createProxyFetch()
    assert.equal(typeof handle.insecureAgent, 'object')
    assert.equal(typeof handle.insecureHttpsAgent, 'object')
    await handle.dispose()
    await dispose()
  })

  it('exposes workspace helpers and resolves an optional workspaceRegistry at call time', async () => {
    const root = new Context()
    let attached: string | undefined
    const workspace = {
      id: 'w1',
      path: 'C:\\project',
      title: 'Project',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      sessionIds: [],
      setTitle: async () => {},
      attachSession: async (sessionId: string) => { attached = String(sessionId) },
      insertSessionBefore: async () => {},
      detachSession: async () => {},
      status: async () => 'ok' as const,
    } as unknown as DshWorkspaceLike
    const registry = {
      resolveByPath: async () => undefined,
      create: async () => workspace,
    } as unknown as DshWorkspaceRegistryLike
    ;(root as unknown as { provide(name: string, value: unknown): unknown }).provide('workspaceRegistry', registry)
    const fiber = await root.plugin(ToolkitProvider)
    const service = root.get('magicaToolkit') as ToolkitService | undefined
    assert.ok(service)
    assert.equal(service.getWorkspaceRegistry(), registry)
    assert.equal(service.normalizeProjectPath('C:\\project\\'), 'C:\\project')
    const result = await service.ensureWorkspace('C:\\project', { attachSessionId: 's1' })
    assert.equal(result, workspace)
    assert.equal(attached, 's1')
    await fiber.dispose()
  })

  it('returns undefined for lookup/ensure and throws for create when no registry exists', async () => {
    const { service, dispose } = await loadToolkit()
    assert.equal(service.getWorkspaceRegistry(), undefined)
    assert.equal(await service.findWorkspace('C:\\project'), undefined)
    assert.equal(await service.ensureWorkspace('C:\\project'), undefined)
    await assert.rejects(() => service.createWorkspace('C:\\project'), /workspaceRegistry/)
    await dispose()
  })
})
