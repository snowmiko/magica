import test from 'node:test'
import assert from 'node:assert/strict'

import { CastboardIssueApi } from '../src/issue/issue.ts'

test('issue list forwards excludeSource to the transport', async () => {
  const calls: Array<{ name: string; options?: { query?: Record<string, unknown> } }> = []
  const transport = {
    call: async (name: string, _params: unknown, options?: { query?: Record<string, unknown> }) => {
      calls.push({ name, options })
      return { ok: true, status: 200, data: { total: 0, pageNum: 1, pageSize: 20, items: [] } }
    },
  }
  const api = new CastboardIssueApi(transport as never)

  const result = await api.list({ pageNum: 1, pageSize: 20, mine: true, excludeSource: 'im' })

  assert.equal(result.ok, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0]?.name, 'issueList')
  assert.equal(calls[0]?.options?.query?.excludeSource, 'im')
  assert.equal(calls[0]?.options?.query?.mine, true)
})
