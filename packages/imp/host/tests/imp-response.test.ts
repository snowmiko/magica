import test from 'node:test'
import assert from 'node:assert/strict'

import { buildImpResponseSpec, MAX_RESPONSE_CHARS } from '../src/tools/imp-response.ts'

test('imp_response rejects text above the safety limit before sending', async () => {
  let sent = 0
  const spec = buildImpResponseSpec({
    respond: async () => {
      sent += 1
      return { ok: true }
    },
  })

  const result = await spec.execute(
    { text: '测'.repeat(MAX_RESPONSE_CHARS + 1) },
    { sessionId: 'session-1' },
  )
  assert.deepEqual(result, { ok: false, error: 'text-too-long' })
  assert.equal(sent, 0)
})

test('imp_response at stays adapter-defined rather than hard-coding Lark mention values', () => {
  const spec = buildImpResponseSpec({
    respond: async () => ({ ok: true }),
  })
  const at = spec.parameters.at as { description?: string }
  const description = at.description ?? ''
  assert.match(description, /channel adapter/i)
  assert.match(description, /trackId/)
  assert.doesNotMatch(description, /open_id/)
  assert.doesNotMatch(description, /group chats/i)
})

test('imp_response still accepts a 5000-character reply and the exact limit', async () => {
  const sent: string[] = []
  const spec = buildImpResponseSpec({
    respond: async (_sessionId, message) => {
      sent.push(message.text)
      return { ok: true }
    },
  })

  const normal = await spec.execute(
    { text: '测'.repeat(5000) },
    { sessionId: 'session-1' },
  )
  assert.equal(normal.ok, true)

  const atLimit = await spec.execute(
    { text: 'x'.repeat(MAX_RESPONSE_CHARS) },
    { sessionId: 'session-1' },
  )
  assert.equal(atLimit.ok, true)
  assert.deepEqual(sent.map(text => text.length), [5000, MAX_RESPONSE_CHARS])
})
