import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import type { DshWorkspaceLike, DshWorkspaceRegistryLike, ToolkitService } from '@meiyukichan/dsh-magica-spellbook-contract'
import { describe, it } from 'node:test'
import ToolkitProvider from '../src/index.ts'
import { fakeRequest, fakeResponse } from './helpers/fake.ts'

async function loadToolkit(): Promise<{ root: Context; service: ToolkitService; dispose(): Promise<void> }> {
  const root = new Context()
  const fiber = await root.plugin(ToolkitProvider)
  const service = root.get('magicaToolkit') as ToolkitService | undefined
  assert.ok(service)
  return { root, service, dispose: () => fiber.dispose() }
}

describe('ctx.magicaToolkit behavior', () => {
  it('covers path helpers', async () => {
    const { service, dispose } = await loadToolkit()
    assert.equal(service.resolveDshHome({ DSH_HOME: ' D:/home ' }), 'D:/home')
    assert.equal(service.resolveDshHome({}), service.dshHomePath())
    assert.equal(service.dshHomePath('logs', 'pkg'), `${service.resolveDshHome({})}/logs/pkg`.replaceAll('/', '\\'))
    assert.equal(typeof service.userHome(), 'string')
    await dispose()
  })

  it('covers response and request helpers', async () => {
    const { service, dispose } = await loadToolkit()

    const response = fakeResponse()
    service.sendResponse(response, 204, 'body', { 'x-test': '1' })
    assert.equal(response.status, 204)
    assert.equal(response.headers['x-test'], '1')
    assert.equal(response.body, 'body')

    const json = fakeResponse()
    service.sendJson(json, 200, { ok: true })
    assert.deepEqual(json.json(), { ok: true })
    assert.equal(json.headers['cache-control'], 'no-store')

    const text = fakeResponse()
    service.sendText(text, 200, 'plain', 'text/custom')
    assert.equal(text.body, 'plain')
    assert.equal(text.headers['content-type'], 'text/custom')

    const notAllowed = fakeResponse()
    service.sendMethodNotAllowed(notAllowed, 'GET, POST')
    assert.equal(notAllowed.status, 405)
    assert.equal(notAllowed.headers['allow'], 'GET, POST')

    assert.equal(service.sameOrigin(fakeRequest({ headers: { origin: 'http://127.0.0.1:3081' } })), true)
    assert.equal(service.sameOrigin(fakeRequest({ headers: { origin: 'http://evil.example' } })), false)
    assert.equal(service.queryOf(fakeRequest({ url: '/x?a=1&a=2&bad=%ZZ' }), 'a'), '1')
    assert.deepEqual(await service.readJsonBody(fakeRequest({ body: '{"a":1}' })), { a: 1 })
    await assert.rejects(() => service.readJsonBody(fakeRequest({ body: '{"a":1}' }), 3), /too large/)
    await dispose()
  })

  it('covers jsonRoute, createJsonRouter, trust and host gates', async () => {
    const { service, dispose } = await loadToolkit()

    const routeResponse = fakeResponse()
    const route = service.jsonRoute({
      method: 'POST',
      handler: (body) => ({ status: 201, body: { received: body } }),
    })
    await route(
      fakeRequest({ method: 'POST', body: '{"name":"demo"}', headers: { origin: 'http://127.0.0.1:3081' } }),
      routeResponse,
    )
    assert.equal(routeResponse.status, 201)
    assert.deepEqual(routeResponse.json(), { received: { name: 'demo' } })

    const routerResponse = fakeResponse()
    const router = service.createJsonRouter({
      prefix: '/api',
      routes: [{
        method: 'GET',
        path: '/ping',
        handler: ({ response }) => {
          response.end('pong')
        },
      }],
    })
    await router(
      fakeRequest({ method: 'GET', url: '/api/ping', headers: { origin: 'http://127.0.0.1:3081' } }),
      routerResponse,
    )
    assert.equal(routerResponse.body, 'pong')

    assert.equal(service.isTrustedInbound(fakeRequest(), 'strict'), false)
    assert.equal(service.isTrustedInbound(fakeRequest(), 'browser'), true)
    assert.equal(service.isLoopbackHost('127.0.0.1:3080'), true)
    assert.equal(service.isLoopbackHost('192.168.1.2'), false)
    assert.equal(service.isTrustedHost('127.0.0.1:3080'), true)
    assert.equal(service.isTrustedHost('evil.example', ['evil.example']), true)
    await dispose()
  })

  it('covers jsonRoute failure gates and sendResponse headersSent guard', async () => {
    const { service, dispose } = await loadToolkit()
    const origin = { origin: 'http://127.0.0.1:3081' }

    const route = service.jsonRoute({
      method: 'GET',
      handler: () => ({ ok: true }),
    })

    const methodResponse = fakeResponse()
    await route(fakeRequest({ method: 'POST', body: '{}', headers: origin }), methodResponse)
    assert.equal(methodResponse.status, 405)

    const originResponse = fakeResponse()
    await route(fakeRequest({ method: 'GET' }), originResponse)
    assert.equal(originResponse.status, 403)

    const failingRoute = service.jsonRoute({
      method: 'GET',
      handler: () => { throw new Error('route failed') },
    })
    const errorResponse = fakeResponse()
    await failingRoute(fakeRequest({ method: 'GET', headers: origin }), errorResponse)
    assert.equal(errorResponse.status, 500)
    assert.match(errorResponse.body, /route failed/)

    const response = fakeResponse()
    response.writeHead(200, {})
    response.end('already sent')
    service.sendResponse(response, 500, 'ignored')
    assert.equal(response.body, 'already sent')
    await dispose()
  })

  it('covers proxy fetch and limited fetch handles', async () => {
    const { service, dispose } = await loadToolkit()
    const handle = service.createProxyFetch()
    assert.equal(typeof handle.fetch, 'function')
    assert.equal(typeof handle.insecureFetch, 'function')
    assert.equal(typeof handle.configuredProxy, 'function')
    assert.equal(typeof handle.insecureAgent, 'object')
    assert.equal(typeof handle.insecureHttpsAgent, 'object')
    await handle.dispose()

    let calls = 0
    const limited = service.createLimitedFetch(async () => {
      calls += 1
      return new Response('ok')
    }, 1)
    assert.equal(await (await limited('http://example.test')).text(), 'ok')
    await limited('http://example.test')
    assert.equal(calls, 2)
    await dispose()
  })

  it('covers workspace lookup, ensure and create paths', async () => {
    const root = new Context()
    const workspace = {
      id: 'w1',
      path: 'C:\\project',
      title: 'Project',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      sessionIds: [],
      setTitle: async () => {},
      attachSession: async () => {},
      insertSessionBefore: async () => {},
      detachSession: async () => {},
      status: async () => 'ok' as const,
    } as unknown as DshWorkspaceLike
    let resolveResult: DshWorkspaceLike | undefined
    const registry = {
      resolveByPath: async () => resolveResult,
      create: async () => workspace,
    } as unknown as DshWorkspaceRegistryLike
    ;(root as unknown as { provide(name: string, value: unknown): unknown }).provide('workspaceRegistry', registry)
    const fiber = await root.plugin(ToolkitProvider)
    const service = root.get('magicaToolkit') as ToolkitService | undefined
    assert.ok(service)

    resolveResult = workspace
    assert.equal(await service.findWorkspace('C:\\project'), workspace)
    assert.equal(await service.ensureWorkspace('C:\\project'), workspace)
    resolveResult = undefined
    assert.equal(await service.createWorkspace('C:\\project'), workspace)
    await fiber.dispose()
  })
})
