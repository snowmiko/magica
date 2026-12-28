// @ts-nocheck - this test intentionally imports the built lib/index.js artifact
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startServer } from '../lib/index.js'
import { CASTBOARD_ENDPOINTS, capabilityKey } from '@meiyukichan/dsh-magica-teamwork-contract'

test('local server starts on a real port and exposes the full endpoint table', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-teamwork-server-'))
  const running = await startServer({ dataDir: dir, port: 0, log: () => {}, rateLimit: false })
  try {
    const health = await fetch(`http://127.0.0.1:${running.port}/dsh-teamwork/v1/health`)
    assert.equal(health.status, 200)
    const version = await (await fetch(`http://127.0.0.1:${running.port}/dsh-teamwork/v1/version`)).json() as { protocol: string; endpoints: string[] }
    assert.equal(version.protocol, 'dsh-teamwork/1')
    assert.equal(version.endpoints.length, 72)
    const expected = [...new Set(Object.values(CASTBOARD_ENDPOINTS).map((endpoint) => capabilityKey(endpoint)))].sort()
    assert.deepEqual([...version.endpoints].sort(), expected)
    assert.ok(version.endpoints.includes('POST /devices/report'))
    assert.ok(version.endpoints.includes('GET /projects/:id/accounts'))
    assert.ok(version.endpoints.includes('POST /admin/accounts/:accountId/password'))
    assert.ok(version.endpoints.includes('PATCH /ultra/discussions/:discussionId/members/:accountId'))
    assert.ok(version.endpoints.includes('GET /ultra/events/cursor'))
  } finally {
    await running.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('local server honors prefix from config.json', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-teamwork-server-prefix-'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ prefix: '/custom/teamwork' }), 'utf8')
  const running = await startServer({ dataDir: dir, port: 0, log: () => {}, rateLimit: false })
  try {
    const health = await fetch(`http://127.0.0.1:${running.port}/custom/teamwork/health`)
    assert.equal(health.status, 200)
    const legacy = await fetch(`http://127.0.0.1:${running.port}/dsh-teamwork/v1/health`)
    assert.equal(legacy.status, 404)
  } finally {
    await running.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
