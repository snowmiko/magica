import test from 'node:test'
import assert from 'node:assert/strict'

import { createRoutes } from '../src/http/routes/index.ts'

test('data-plane route performs a fresh probe on every request', async () => {
  let calls = 0
  const deps = new Proxy(
    {
      dataPlaneProbe: async () => {
        calls += 1
        return calls === 1
          ? { ok: false, reason: 'shared library unreachable' }
          : { ok: true }
      },
    },
    {
      get(target, property) {
        if (property in target) return Reflect.get(target, property)
        return () => undefined
      },
    },
  )
  const routes = createRoutes(deps as never)
  const route = routes.find(item => item.method === 'GET' && item.path === '/data-plane')
  assert.ok(route)
  assert.deepEqual(await route.handler({} as never), { ok: false, reason: 'shared library unreachable' })
  assert.deepEqual(await route.handler({} as never), { ok: true })
  assert.equal(calls, 2)
})

test('castboard route table no longer exposes teamwork project/device/login management', () => {
  const deps = new Proxy({}, {
    get: () => () => undefined,
  })
  const routes = createRoutes(deps as never)
  const paths = new Set(routes.map(route => route.path))
  assert.ok(paths.has('/state'))
  assert.ok(paths.has('/tasks'))
  assert.ok(paths.has('/issues'))
  for (const removed of ['/projects', '/projects/mine', '/devices/mine', '/devices', '/auth', '/auth/login']) {
    assert.equal(paths.has(removed), false, removed)
  }
  assert.equal(routes.some(route => route.path.includes('/devices')), false)
  assert.equal(routes.some(route => route.path.startsWith('/projects')), false)
  assert.equal(routes.some(route => route.path.startsWith('/auth')), false)
})
