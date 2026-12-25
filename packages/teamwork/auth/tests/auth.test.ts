import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CastboardAuth, CredentialStore } from '../src/index.ts'

test('credential store encrypts the session and CastboardAuth exchanges headers', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-teamwork-auth-'))
  try {
    const server = 'http://127.0.0.1:4010/dsh-teamwork/v1'
    const store = new CredentialStore(home)
    store.save({
      v: 2,
      server,
      accountId: 'auth-test',
      displayName: 'Auth Test',
      accountToken: 'a'.repeat(64),
      ttlSeconds: 3600,
      auth: null,
      savedAt: new Date().toISOString(),
    })
    const raw = readFileSync(join(home, '.credentials.json'), 'utf8')
    assert.equal(raw.includes('auth-test'), false)
    assert.equal(raw.includes('a'.repeat(64)), false)
    assert.equal(store.load()?.accountId, 'auth-test')

    let exchanges = 0
    const auth = new CastboardAuth({
      home,
      serverKey: server,
      authExchange: async (input) => {
        exchanges += 1
        return { accountId: input.accountId, headers: { 'x-auth': `grant-${exchanges}` }, expiresAt: Date.now() + 60_000 }
      },
    })
    assert.equal(auth.state, 'authenticated')
    assert.deepEqual(await auth.headers(), { 'x-auth': 'grant-1' })
    auth.rotateAccountToken('b'.repeat(64), 7200)
    assert.deepEqual(await auth.headers(), { 'x-auth': 'grant-2' })
    assert.equal(auth.accountToken, 'b'.repeat(64))
    auth.clearMemory()
    assert.equal(await auth.headers(), null)
    assert.equal(auth.accountToken, null)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
