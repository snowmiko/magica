import test from 'node:test'
import assert from 'node:assert/strict'

import type { TeamworkServiceFace } from '@meiyukichan/dsh-magica-teamwork-contract'

import { handleTeamworkPanelRequest } from '../src/panel-bff.ts'

interface ProjectListCall {
  pageNum?: number
  pageSize?: number
  keyword?: string
  mine?: boolean
  sort?: string
}

interface IssueListCall {
  pageNum?: number
  pageSize?: number
  keyword?: string
  status?: string
  mine?: boolean
  excludeSource?: string
}

test('panel BFF keeps project pagination and forwards mine/sort', async () => {
  const calls: ProjectListCall[] = []
  const page = { total: 31, pageNum: 2, pageSize: 12, items: [{ id: 1, name: 'A' }] }
  const service = {
    teamwork: {
      project: {
        list: async (query: ProjectListCall) => {
          calls.push(query)
          return { ok: true, status: 200, data: page }
        },
      },
    },
  } as unknown as TeamworkServiceFace

  const result = await handleTeamworkPanelRequest(
    service,
    'GET',
    'projects/mine',
    new URLSearchParams({ pageNum: '2', pageSize: '12', keyword: 'foo', sort: 'name' }),
    {},
  )
  assert.equal(result.status, 200)
  assert.deepEqual(calls, [{
    pageNum: 2,
    pageSize: 12,
    keyword: 'foo',
    includeArchived: false,
    sort: 'name',
    mine: true,
  }])
  assert.deepEqual(result.value, page)
})

test('panel BFF issues/mine requests server-side mine filtering and returns the full page', async () => {
  const calls: IssueListCall[] = []
  const page = {
    total: 9,
    pageNum: 3,
    pageSize: 20,
    items: [{
      issueId: 'issue-1',
      title: 'Test issue',
      status: 'pending',
      urgency: 'normal',
      assignee: 'bob',
      updatedAt: '2026-12-21T00:00:00.000Z',
    }],
  }
  const service = {
    accountId: 'alice',
    issue: {
      list: async (query: IssueListCall) => {
        calls.push(query)
        return { ok: true, status: 200, data: page }
      },
    },
  } as unknown as TeamworkServiceFace

  const result = await handleTeamworkPanelRequest(
    service,
    'GET',
    'issues/mine',
    new URLSearchParams({ pageNum: '3', pageSize: '20', keyword: 'fix', status: 'pending' }),
    {},
  )
  assert.equal(result.status, 200)
  assert.deepEqual(calls, [{
    pageNum: 3,
    pageSize: 20,
    keyword: 'fix',
    status: 'pending',
    mine: true,
    excludeSource: 'im',
  }])
  assert.deepEqual(result.value, {
    total: 9,
    pageNum: 3,
    pageSize: 20,
    items: [{
      id: 'issue-1',
      title: 'Test issue',
      status: 'pending',
      urgency: 'normal',
      assignee: 'bob',
      updatedAt: '2026-12-21T00:00:00.000Z',
    }],
  })
})
