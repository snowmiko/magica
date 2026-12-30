import test from 'node:test'
import assert from 'node:assert/strict'

import { createSdkFaces, probeSdkConnection } from '../src/pipeline/sdk-face.ts'

test('connection probe recovers when the Teamwork service becomes reachable', async () => {
  let reachable = false
  const service = {
    baseUrl: 'http://teamwork.example:3939',
    probe: async () => reachable
      ? { ok: true, status: 200, data: { protocol: 'dsh-teamwork/1', endpoints: [] } }
      : { ok: false, status: 0, code: 'network_error', reason: 'fetch failed: connect ECONNREFUSED 127.0.0.1:3939' },
  }
  const failed = await probeSdkConnection(service as never)
  assert.match(failed ?? '', /network_error/)
  assert.match(failed ?? '', /ECONNREFUSED/)
  reachable = true
  assert.equal(await probeSdkConnection(service as never), undefined)
})

test('connection probe keeps the service receiver for ops.probe', async () => {
  const service = {
    baseUrl: 'http://teamwork.example:3939',
    ops: {
      async version() {
        return { ok: true, status: 200, data: { protocol: 'dsh-teamwork/1', endpoints: [] } }
      },
      async probe() {
        return await (this as { version(): Promise<unknown> }).version()
      },
    },
  }
  assert.equal(await probeSdkConnection(service as never), undefined)
})

test('castboard consumes the injected teamwork service without mutating it', async () => {
  const service = {
    state: 'authenticated',
    accountId: 'alice',
    accountDisplayName: 'Alice',
    globalRole: 'member',
    mineInstance: '127.0.0.1:3080',
    baseUrl: 'http://127.0.0.1:3939',
    auth: { me: async () => ({ ok: true, data: { globalRole: 'member' } }) },
    issueRouting: async () => ({ ok: true, data: {} }),
    issueRunning: async () => ({ ok: true, data: {} }),
    issueRouted: async () => ({ ok: true, data: {} }),
    issueAbandon: async () => ({ ok: true, data: {} }),
  }
  const logger = { logEvent() {} }
  Object.defineProperty(service, 'logger', {
    get: () => logger,
    enumerable: true,
    configurable: false,
  })

  const faces = await createSdkFaces({ service: service as never, instance: '127.0.0.1:3080' })
  assert.ok(faces.routing !== undefined)
  assert.equal(faces.missing.includes('routing'), false)
  assert.equal(faces.auth?.status().accountId, 'alice')
  assert.equal(Object.getOwnPropertyDescriptor(service, 'logger')?.get?.(), logger)
})

test('groupMembers unwraps paginated project member responses', async () => {
  const service = {
    state: 'authenticated',
    accountId: 'alice',
    accountDisplayName: 'Alice',
    globalRole: 'member',
    mineInstance: '192.168.3.7:3080',
    baseUrl: 'http://127.0.0.1:3939',
    auth: { me: async () => ({ ok: true, data: { globalRole: 'member' } }) },
    project: {
      mine: async () => ({ ok: true, status: 200, data: [] }),
      members: async () => ({
        ok: true,
        status: 200,
        data: {
          total: 1,
          pageNum: 1,
          pageSize: 20,
          items: [{ accountId: 'alice', displayName: 'Alice', memberKind: 'human', role: 'owner' }],
        },
      }),
    },
  }
  const faces = await createSdkFaces({ service: service as never, instance: '192.168.3.7:3080' })
  const members = await faces.query?.groupMembers('24')
  assert.equal(members?.total, 1)
  assert.equal(members?.truncated, false)
  assert.equal(members?.items.length, 1)
  assert.equal(members?.items[0]?.id, 'alice')
  assert.equal(members?.items[0]?.account, 'alice')
  assert.equal(members?.items[0]?.label, 'Alice')
})

test('groupMembers pages through large member lists and marks the 500-member cap', async () => {
  const all = Array.from({ length: 600 }, (_, index) => ({
    accountId: `user-${index + 1}`,
    displayName: `User ${index + 1}`,
    memberKind: 'human',
    role: 'member',
  }))
  const calls: Array<{ pageNum?: number; pageSize?: number }> = []
  const service = {
    state: 'authenticated',
    accountId: 'alice',
    accountDisplayName: 'Alice',
    globalRole: 'member',
    mineInstance: '192.168.3.7:3080',
    baseUrl: 'http://127.0.0.1:3939',
    auth: { me: async () => ({ ok: true, data: { globalRole: 'member' } }) },
    project: {
      mine: async () => ({ ok: true, status: 200, data: [] }),
      members: async (_projectId: string, query: { pageNum?: number; pageSize?: number } = {}) => {
        calls.push(query)
        const pageNum = query.pageNum ?? 1
        const pageSize = query.pageSize ?? 20
        return {
          ok: true,
          status: 200,
          data: {
            total: all.length,
            pageNum,
            pageSize,
            items: all.slice((pageNum - 1) * pageSize, pageNum * pageSize),
          },
        }
      },
    },
  }
  const faces = await createSdkFaces({ service: service as never, instance: '192.168.3.7:3080' })
  const members = await faces.query?.groupMembers('24')
  assert.equal(members?.total, 600)
  assert.equal(members?.truncated, true)
  assert.equal(members?.items.length, 500)
  assert.deepEqual(calls, [
    { pageNum: 1, pageSize: 200 },
    { pageNum: 2, pageSize: 200 },
    { pageNum: 3, pageSize: 200 },
  ])
})

test('sdk faces expose the global comment cursor for startup alignment', async () => {
  const service = {
    state: 'authenticated',
    accountId: 'alice',
    accountDisplayName: 'Alice',
    globalRole: 'member',
    mineInstance: '127.0.0.1:3080',
    baseUrl: 'http://127.0.0.1:3939',
    auth: { me: async () => ({ ok: true, data: { globalRole: 'member' } }) },
    issue: {
      comment: {
        listSince: async () => ({ ok: true, status: 200, data: { items: [], nextSinceId: 0 } }),
      },
    },
    castboardAddIssueComments: async () => ({ ok: true, status: 200, data: { written: 0, failed: [] } }),
    castboardCommentCursor: async () => ({ ok: true, status: 200, data: 42 }),
  }
  const faces = await createSdkFaces({ service: service as never, instance: '127.0.0.1:3080' })
  assert.equal(await faces.comments?.cursor?.(), 42)
})
