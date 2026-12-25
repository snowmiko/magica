// @ts-nocheck - this test intentionally imports the built lib/index.js artifact
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { openTeamworkStore } from '../lib/index.js'

function toUser(session) {
  return {
    accountId: session.account.accountId,
    displayName: session.account.displayName,
    globalRole: session.account.globalRole,
    status: session.account.status,
  }
}

test('project list supports mine, name sort and pagination; issue list supports mine and excludeSource', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-teamwork-store-'))
  const store = openTeamworkStore({
    dataDir: dir,
    dbPath: ':memory:',
    tokenTtlSeconds: 3600,
    registration: 'open',
    authCacheTtlMs: 0,
    privateMemberLimit: 5,
    maxUploadBytes: 1024,
  })
  try {
    const alice = toUser(await store.accounts.register({
      accountId: 'alice',
      password: Buffer.from('correct horse battery').toString('base64'),
      displayName: 'Alice',
    }))
    const bob = toUser(await store.accounts.register({
      accountId: 'bob',
      password: Buffer.from('another good passphrase').toString('base64'),
      displayName: 'Bob',
    }))

    for (const name of ['C', 'A', 'B']) {
      store.projects.create(alice, { name, visibility: 'public' })
    }
    store.projects.create(bob, { name: 'D', visibility: 'private' })

    const mineFirst = store.projects.list(alice, { pageNum: 1, pageSize: 2, sort: 'name', mine: true })
    assert.equal(mineFirst.total, 3)
    assert.deepEqual(mineFirst.items.map(project => project.name), ['A', 'B'])
    const mineSecond = store.projects.list(alice, { pageNum: 2, pageSize: 2, sort: 'name', mine: true })
    assert.deepEqual(mineSecond.items.map(project => project.name), ['C'])
    const allForAdmin = store.projects.list(alice, { pageNum: 1, pageSize: 20 })
    assert.equal(allForAdmin.total, 4)
    const mineForBob = store.projects.list(bob, { pageNum: 1, pageSize: 20 })
    assert.deepEqual(mineForBob.items.map(project => project.name), ['D'])

    store.issues.batchCreate(alice, [{ title: 'alice->bob', assignee: 'bob' }])
    store.issues.batchCreate(bob, [{ title: 'bob->alice', assignee: 'alice' }])
    store.issues.batchCreate(bob, [{ title: 'bob->bob', assignee: 'bob' }])
    store.issues.batchCreate(alice, [{ title: 'alice->alice', assignee: 'alice' }])

    const aliceIssues = store.issues.list({ pageNum: 1, pageSize: 2, mine: true }, alice)
    assert.equal(aliceIssues.total, 3)
    assert.equal(aliceIssues.items.length, 2)
    assert.ok(!aliceIssues.items.some(issue => issue.title === 'bob->bob'))
    const bobIssues = store.issues.list({ pageNum: 1, pageSize: 20, mine: true }, bob)
    assert.equal(bobIssues.total, 3)
    assert.ok(bobIssues.items.some(issue => issue.title === 'bob->bob'))
    assert.equal(store.issues.list({ pageNum: 1, pageSize: 20 }).total, 4)

    store.issues.batchCreate(bob, [{ title: 'im main channel', assignee: 'bob', source: 'im' }])
    const bobWithIm = store.issues.list({ pageNum: 1, pageSize: 20, mine: true }, bob)
    assert.equal(bobWithIm.total, 4)
    assert.ok(bobWithIm.items.some(issue => issue.source === 'im'))
    const bobWithoutIm = store.issues.list({ pageNum: 1, pageSize: 20, mine: true, excludeSource: 'im' }, bob)
    assert.equal(bobWithoutIm.total, 3)
    assert.ok(!bobWithoutIm.items.some(issue => issue.source === 'im'))
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
