import test from 'node:test'
import assert from 'node:assert/strict'

import { CastboardTransport } from '../src/transport.ts'

test('network error reason includes the fetch cause chain', async () => {
  const refused = Object.assign(
    new Error('connect ECONNREFUSED 127.0.0.1:3939'),
    { code: 'ECONNREFUSED' },
  )
  const fetchError = Object.assign(new TypeError('fetch failed'), { cause: refused })
  const transport = new CastboardTransport({
    baseUrl: 'http://127.0.0.1:3939/dsh-teamwork/v1',
    retries: 0,
    fetchImpl: async () => { throw fetchError },
  })
  try {
    const result = await transport.request('/health', { auth: 'public', idempotent: false })
    assert.equal(result.ok, false)
    if (result.ok) return
    assert.equal(result.code, 'network_error')
    assert.match(result.reason, /fetch failed/)
    assert.match(result.reason, /connect ECONNREFUSED 127\.0\.0\.1:3939/)
    assert.match(result.reason, /ECONNREFUSED/)
  } finally {
    await transport.dispose()
  }
})
