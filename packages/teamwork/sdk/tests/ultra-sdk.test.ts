import test from 'node:test'
import assert from 'node:assert/strict'

import { CastboardProjectApi } from '../src/project.ts'
import { CastboardTeamworkProjectApi } from '../src/teamwork/project.ts'
import {
  CastboardUltraApi,
  CastboardUltraEventApi,
} from '../src/ultra.ts'
import {
  CASTBOARD_ENDPOINT_OWNER,
  CASTBOARD_ENDPOINTS,
  type CastboardEndpointName,
} from '../src/endpoints.ts'

interface Call {
  name: string
  params: Record<string, unknown>
  options?: { query?: Record<string, unknown>; body?: Record<string, unknown> }
}

function transport(data: unknown = { total: 0, pageNum: 1, pageSize: 20, items: [] }) {
  const calls: Call[] = []
  return {
    calls,
    call: async (name: string, params: Record<string, unknown> = {}, options?: Call['options']) => {
      calls.push({ name, params, options })
      return { ok: true as const, status: 200, data }
    },
  }
}

test('endpoint table includes the ultra surface and PATCH, with complete owner coverage', () => {
  assert.equal(CASTBOARD_ENDPOINTS.teamworkProjectMemberUpdate.method, 'PATCH')
  assert.equal(CASTBOARD_ENDPOINTS.ultraAssistantReport.path, '/ultra/assistants/report')
  assert.equal(CASTBOARD_ENDPOINTS.ultraDiscussionDetail.path, '/ultra/discussions/{discussionId}')
  assert.equal(CASTBOARD_ENDPOINTS.ultraDiscussionMemberReady.path, '/ultra/discussions/{discussionId}/members/{accountId}/ready')
  assert.equal(CASTBOARD_ENDPOINTS.ultraMessageList.path, '/ultra/discussions/{discussionId}/messages')
  assert.equal(CASTBOARD_ENDPOINTS.ultraEventCursor.path, '/ultra/events/cursor')

  const names = Object.keys(CASTBOARD_ENDPOINTS) as CastboardEndpointName[]
  const owned = Object.values(CASTBOARD_ENDPOINT_OWNER).flat() as CastboardEndpointName[]
  assert.deepEqual([...new Set(names)].sort(), [...new Set(owned)].sort())
  assert.equal(owned.length, names.length)
})

test('ultra assistant/discussion/member/message methods forward the documented contracts', async () => {
  const t = transport({ total: 1, pageNum: 1, pageSize: 20, items: [] })
  const api = new CastboardUltraApi(t as never)

  await api.assistant.report({
    instance: '10.0.0.2:3080',
    assistants: [{ assistantId: 'a1', name: 'A', templateId: 't1' }],
  })
  assert.equal(t.calls[0]?.name, 'ultraAssistantReport')
  assert.equal(t.calls[0]?.options?.body?.instance, '10.0.0.2:3080')

  await api.assistant.list({ projectId: 24, status: 'active' })
  assert.equal(t.calls[1]?.name, 'ultraAssistantList')
  assert.equal(t.calls[1]?.options?.query?.projectId, 24)

  await api.projectAssistant.list(24, { pageSize: 999 })
  assert.equal(t.calls[2]?.name, 'projectAssistantList')
  assert.deepEqual(t.calls[2]?.params, { id: 24 })
  assert.equal(t.calls[2]?.options?.query?.pageSize, 200)

  await api.projectAssistant.add(24, { assistantId: 'a1', summary: '负责统筹' })
  assert.equal(t.calls[3]?.name, 'projectAssistantAdd')
  assert.equal(t.calls[3]?.options?.body?.assistantId, 'a1')

  await api.projectAssistant.update(24, 'a1', { capabilities: ['api'] })
  assert.equal(t.calls[4]?.name, 'projectAssistantUpdate')
  assert.deepEqual(t.calls[4]?.params, { id: 24, assistantId: 'a1' })

  await api.projectAssistant.remove(24, 'a1')
  assert.equal(t.calls[5]?.name, 'projectAssistantRemove')

  await api.discussion.create({
    projectId: 24,
    name: '接口讨论',
    ultraAssistantId: 'a0',
    ultraResponsibility: '统筹',
    members: [{ memberKind: 'human', accountId: 'u1', responsibility: '验收' }],
  })
  assert.equal(t.calls[6]?.name, 'ultraDiscussionCreate')
  assert.equal(t.calls[6]?.options?.body?.projectId, 24)

  await api.discussion.list({ mine: true })
  assert.equal(t.calls[7]?.name, 'ultraDiscussionList')
  assert.equal(t.calls[7]?.options?.query?.mine, true)

  await api.discussion.get('d1')
  assert.equal(t.calls[8]?.name, 'ultraDiscussionDetail')
  assert.deepEqual(t.calls[8]?.params, { discussionId: 'd1' })

  await api.discussion.close('d1')
  assert.equal(t.calls[9]?.name, 'ultraDiscussionClose')

  await api.discussionMember.list('d1', { memberKind: 'assistant', status: 'ready' })
  assert.equal(t.calls[10]?.name, 'ultraDiscussionMemberList')
  assert.equal(t.calls[10]?.options?.query?.status, 'ready')

  await api.discussionMember.add('d1', {
    members: [{ memberKind: 'assistant', accountId: 'a1', responsibility: '数据库' }],
  })
  assert.equal(t.calls[11]?.name, 'ultraDiscussionMemberAdd')

  await api.discussionMember.update('d1', 'u1', { responsibility: '改为验收' })
  assert.equal(t.calls[12]?.name, 'ultraDiscussionMemberUpdate')
  assert.equal(t.calls[12]?.options?.body?.responsibility, '改为验收')

  await api.discussionMember.ready('d1', 'a1', { trackId: 'track-1' })
  assert.equal(t.calls[13]?.name, 'ultraDiscussionMemberReady')
  assert.equal(t.calls[13]?.options?.body?.trackId, 'track-1')

  await api.discussionMember.failed('d1', 'a1', { error: 'track lost' })
  assert.equal(t.calls[14]?.name, 'ultraDiscussionMemberFailed')
  assert.equal(t.calls[14]?.options?.body?.error, 'track lost')

  await api.discussionMember.remove('d1', 'a1')
  assert.equal(t.calls[15]?.name, 'ultraDiscussionMemberRemove')

  await api.message.send('d1', { author: 'a1', authorType: 'assistant', receiver: 'u1', receiverType: 'human', content: 'hi' })
  assert.equal(t.calls[16]?.name, 'ultraMessageSend')
  assert.equal(t.calls[16]?.options?.body?.content, 'hi')

  await api.message.list('d1', { pageSize: 50 })
  assert.equal(t.calls[17]?.name, 'ultraMessageList')
  assert.equal(t.calls[17]?.options?.query?.pageSize, 50)
})

test('event list clamps incremental parameters and cursor folds maxId to a number', async () => {
  const t = transport({ items: [], nextSinceId: 9, hasMore: false })
  t.call = async (name, params = {}, options) => {
    t.calls.push({ name, params, options })
    return { ok: true, status: 200, data: name === 'ultraEventCursor' ? { maxId: 12 } : { items: [], nextSinceId: 9, hasMore: false } } as never
  }
  const api = new CastboardUltraEventApi(t as never)

  const listed = await api.list({ sinceId: -3, limit: 99999 })
  assert.equal(listed.ok, true)
  assert.equal(t.calls[0]?.options?.query?.sinceId, 0)
  assert.equal(t.calls[0]?.options?.query?.limit, 2000)

  const cursor = await api.cursor()
  assert.equal(cursor.ok, true)
  if (cursor.ok) assert.equal(cursor.data, 12)
})

test('project members are paginated and member paths support assistant member operations', async () => {
  const page = { total: 1, pageNum: 1, pageSize: 20, items: [] }
  const t = transport(page)
  const read = new CastboardProjectApi(t as never)
  const write = new CastboardTeamworkProjectApi(t as never)

  const listed = await read.members(24, { memberKind: 'assistant', pageSize: 500 })
  assert.equal(listed.ok, true)
  assert.equal(t.calls[0]?.name, 'projectMembers')
  assert.equal(t.calls[0]?.options?.query?.pageSize, 200)

  await write.memberAdd(24, {
    memberKind: 'assistant',
    accountId: 'a1',
    summary: '负责接口',
    capabilities: ['api'],
  })
  assert.equal(t.calls[1]?.name, 'teamworkProjectMemberAdd')
  assert.equal(t.calls[1]?.options?.body?.memberKind, 'assistant')
  assert.equal(t.calls[1]?.options?.body?.accountId, 'a1')

  await write.memberUpdate(24, 'a1', { capabilities: ['api'] })
  assert.equal(t.calls[2]?.name, 'teamworkProjectMemberUpdate')
  assert.equal(t.calls[2]?.params?.accountId, 'a1')

  await write.memberRemove(24, 'a1')
  assert.equal(t.calls[3]?.name, 'teamworkProjectMemberRemove')
})
