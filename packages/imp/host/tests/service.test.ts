import test from 'node:test'
import assert from 'node:assert/strict'

import { castboardClientOf, castboardLinkTableOf } from '../src/assembly.ts'

test('imp reads interactions and the link table through ctx.magicaCastboard', async () => {
  const service = {
    interactions: {
      list: async () => [{
        id: 'interaction-1',
        kind: 'question',
        sessionId: 'session-1',
        title: 'Question',
        body: 'Pick one',
        options: [{ label: 'A' }, { label: 'B' }],
        createdAt: 1,
      }],
      answerApproval: async () => false,
      answerQuestion: async () => false,
      cancelQuestion: async () => false,
    },
    links: {
      table: () => ({
        revision: 7,
        links: { 'issue-1': { assigneeSessionId: 'session-1' } },
      }),
    },
  }
  const ctx = { get: (name: string) => (name === 'magicaCastboard' ? service : undefined) }
  const client = castboardClientOf(ctx)
  assert.ok(client !== undefined)
  const items = await client.list()
  assert.equal(items.length, 1)
  assert.equal(items[0]?.kind, 'question')
  assert.equal(castboardLinkTableOf(ctx)?.revision, 7)
  assert.equal(castboardLinkTableOf({ get: () => undefined }), undefined)
})
