// @ts-nocheck - intentionally exercises the built server artifact over real HTTP
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startServer } from '../lib/index.js'

const PASSWORD = 'correct horse battery'

test('ultra discussion surface works end to end over HTTP', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-teamwork-ultra-'))
  const running = await startServer({ dataDir: dir, port: 0, log: () => {}, rateLimit: false })
  const base = `http://127.0.0.1:${running.port}/dsh-teamwork/v1`
  try {
    const owner = await register(base, 'ultra-owner', 'owner')
    const u2 = await register(base, 'ultra-u2', 'u2')
    const ownerHeaders = await sign(base, owner)
    const u2Headers = await sign(base, u2)

    const report = await call(base, 'POST', '/ultra/assistants/report', u2Headers, {
      instance: '127.0.0.1:3080',
      assistants: [
        { assistantId: 'asst-1', name: '助手一', templateId: 'lark-assistant', pluginName: 'lark' },
        { assistantId: 'asst-2', name: '助手二', templateId: 'lark-assistant', pluginName: 'lark' },
      ],
    })
    assert.equal(report.status, 200)
    assert.equal(report.data.reported, 2)

    const project = await call(base, 'POST', '/projects', ownerHeaders, {
      name: 'ultra-项目',
      visibility: 'private',
    })
    assert.equal(project.status, 201)
    const projectId = project.data.id

    const addU2 = await call(base, 'POST', `/projects/${projectId}/members`, ownerHeaders, {
      accountId: 'ultra-u2',
      role: 'member',
    })
    assert.equal(addU2.status, 201)

    await register(base, 'ultra-u3', 'u3')
    const addU3 = await call(base, 'POST', `/projects/${projectId}/members`, ownerHeaders, {
      accountId: 'ultra-u3',
      role: 'member',
    })
    assert.equal(addU3.status, 201)
    const promoteU2 = await call(base, 'PUT', '/admin/accounts/ultra-u2/role', ownerHeaders, { role: 'leader' })
    assert.equal(promoteU2.status, 200)
    const removeU3 = await call(base, 'DELETE', `/projects/${projectId}/members/ultra-u3`, u2Headers)
    assert.equal(removeU3.status, 204)
    const leaderProjectView = await call(base, 'GET', `/projects/${projectId}`, u2Headers)
    assert.equal(leaderProjectView.status, 200)
    const leaderMemberView = await call(base, 'GET', `/projects/${projectId}/members`, u2Headers)
    assert.equal(leaderMemberView.status, 200)
    const projectMembersAfterLeaderRemove = await call(base, 'GET', `/projects/${projectId}/members?pageSize=200`, ownerHeaders)
    assert.ok(projectMembersAfterLeaderRemove.data.items.every((member) => member.accountId !== 'ultra-u3'))

    const projectAssistants = await call(base, 'GET', `/projects/${projectId}/assistants`, ownerHeaders)
    assert.equal(projectAssistants.status, 200)

    for (const assistantId of ['asst-1', 'asst-2']) {
      const added = await call(base, 'POST', `/projects/${projectId}/assistants`, ownerHeaders, {
        assistantId,
        summary: `负责 ${assistantId}`,
        capabilities: ['api'],
      })
      assert.equal(added.status, 201)
    }
    const repeatAssistant = await call(base, 'POST', `/projects/${projectId}/assistants`, ownerHeaders, {
      assistantId: 'asst-1',
      capabilities: ['api', 'retry'],
    })
    assert.equal(repeatAssistant.status, 200)
    assert.equal(repeatAssistant.data.assistantId, 'asst-1')

    const deleteHumanViaAssistant = await call(base, 'DELETE', `/projects/${projectId}/assistants/ultra-u2`, ownerHeaders)
    assert.equal(deleteHumanViaAssistant.status, 404)
    const projectMembersAfter = await call(base, 'GET', `/projects/${projectId}/members?pageSize=200`, ownerHeaders)
    assert.ok(projectMembersAfter.data.items.some((member) => member.accountId === 'ultra-u2'))

    const memberPage = await call(base, 'GET', `/projects/${projectId}/members?pageNum=1&pageSize=2&memberKind=assistant`, ownerHeaders)
    assert.equal(memberPage.status, 200)
    assert.equal(memberPage.data.total, 2)
    assert.equal(memberPage.data.items.length, 2)

    const discussion = await call(base, 'POST', '/ultra/discussions', ownerHeaders, {
      projectId,
      name: '接口联调组',
      ultraAssistantId: 'asst-1',
      ultraResponsibility: '负责统筹',
      members: [
        { memberKind: 'human', accountId: 'ultra-u2', responsibility: '负责验收' },
        { memberKind: 'assistant', accountId: 'asst-2', responsibility: '负责实现' },
      ],
    })
    assert.equal(discussion.status, 201)
    const discussionId = discussion.data.discussionId
    assert.equal(discussion.data.status, 'pending')

    const blockedProjectDelete = await call(base, 'DELETE', `/projects/${projectId}`, ownerHeaders)
    assert.equal(blockedProjectDelete.status, 409)
    assert.equal(blockedProjectDelete.data.code, 'project_has_discussions')

    const pendingMessage = await call(base, 'POST', `/ultra/discussions/${discussionId}/messages`, u2Headers, {
      author: 'asst-1',
      authorType: 'assistant',
      receiver: 'asst-2',
      receiverType: 'assistant',
      content: 'too early',
    })
    assert.equal(pendingMessage.status, 409)
    assert.equal(pendingMessage.data.code, 'discussion_not_ready')

    const members = await call(base, 'GET', `/ultra/discussions/${discussionId}/members`, u2Headers)
    assert.equal(members.status, 200)
    assert.equal(members.data.total, 3)

    for (const assistantId of ['asst-1', 'asst-2']) {
      const ready = await call(base, 'POST', `/ultra/discussions/${discussionId}/members/${assistantId}/ready`, u2Headers, {
        trackId: `track-${assistantId}`,
      })
      assert.equal(ready.status, 200)
      assert.equal(ready.data.status, 'ready')
    }
    const readyDiscussion = await call(base, 'GET', `/ultra/discussions/${discussionId}`, ownerHeaders)
    assert.equal(readyDiscussion.status, 200)
    assert.equal(readyDiscussion.data.status, 'ready')

    const uploaded = await uploadFile(base, u2Headers, 'note.txt', 'hello attachment')
    assert.equal(uploaded.status, 201)
    const messagePayload = {
      eventId: 'evt-fixed',
      author: 'asst-1',
      authorType: 'assistant',
      receiver: 'asst-2',
      receiverType: 'assistant',
      content: 'hello',
      attachments: [{ fileId: uploaded.data.fileId, fileName: 'note.txt' }],
    }
    const message = await call(base, 'POST', `/ultra/discussions/${discussionId}/messages`, u2Headers, messagePayload)
    assert.equal(message.status, 201)
    assert.equal(message.data.eventType, 'message')
    assert.equal(message.data.eventId, 'evt-fixed')
    assert.equal(message.data.author, 'asst-1')
    assert.equal(message.data.attachments.length, 1)
    assert.equal(message.data.attachments[0].fileId, uploaded.data.fileId)

    const retried = await call(base, 'POST', `/ultra/discussions/${discussionId}/messages`, u2Headers, messagePayload)
    assert.equal(retried.status, 201)
    assert.equal(retried.data.eventId, 'evt-fixed')
    const conflict = await call(base, 'POST', `/ultra/discussions/${discussionId}/messages`, u2Headers, {
      ...messagePayload,
      content: 'different payload',
    })
    assert.equal(conflict.status, 409)
    assert.equal(conflict.data.code, 'event_id_conflict')

    const duplicateAttachment = await call(base, 'POST', `/ultra/discussions/${discussionId}/messages`, u2Headers, {
      author: 'asst-1',
      authorType: 'assistant',
      receiver: 'asst-2',
      receiverType: 'assistant',
      attachments: [
        { fileId: uploaded.data.fileId, fileName: 'note.txt' },
        { fileId: uploaded.data.fileId, fileName: 'note.txt' },
      ],
    })
    assert.equal(duplicateAttachment.status, 400)

    const attachments = await call(
      base,
      'GET',
      `/attachments?targetType=discussion_event&targetId=${encodeURIComponent(message.data.eventId)}`,
      ownerHeaders,
    )
    assert.equal(attachments.status, 200)
    assert.equal(attachments.data.length, 1)

    const activeDiscussion = await call(base, 'GET', `/ultra/discussions/${discussionId}`, ownerHeaders)
    assert.equal(activeDiscussion.data.status, 'active')

    const frozenAdd = await call(base, 'POST', `/ultra/discussions/${discussionId}/members`, ownerHeaders, {
      members: [{ memberKind: 'human', accountId: 'ultra-u2', responsibility: '不应写入' }],
    })
    assert.equal(frozenAdd.status, 409)
    assert.equal(frozenAdd.data.code, 'discussion_state_conflict')
    const frozenUpdate = await call(base, 'PATCH', `/ultra/discussions/${discussionId}/members/asst-2`, ownerHeaders, {
      responsibility: '不应写入',
    })
    assert.equal(frozenUpdate.status, 409)

    const messages = await call(base, 'GET', `/ultra/discussions/${discussionId}/messages`, ownerHeaders)
    assert.equal(messages.status, 200)
    assert.equal(messages.data.total, 1)
    assert.equal(messages.data.items[0].eventId, message.data.eventId)

    const events = await call(base, 'GET', '/ultra/events?sinceId=0&limit=500', u2Headers)
    assert.equal(events.status, 200)
    assert.ok(events.data.items.some((event) => event.eventType === 'track.create'))
    const messageEvent = events.data.items.find((event) => event.eventType === 'message')
    assert.ok(messageEvent)
    assert.equal(messageEvent.attachments.length, 1)
    const cursor = await call(base, 'GET', '/ultra/events/cursor', u2Headers)
    assert.equal(cursor.status, 200)
    assert.ok(cursor.data.maxId >= events.data.items[events.data.items.length - 1].id)

    const blockedDelete = await call(base, 'DELETE', `/projects/${projectId}/assistants/asst-1`, ownerHeaders)
    assert.equal(blockedDelete.status, 409)
    assert.equal(blockedDelete.data.code, 'discussion_reference_conflict')

    const close = await call(base, 'POST', `/ultra/discussions/${discussionId}/close`, ownerHeaders)
    assert.equal(close.status, 200)
    assert.equal(close.data.status, 'closed')
    const closeAgain = await call(base, 'POST', `/ultra/discussions/${discussionId}/close`, ownerHeaders)
    assert.equal(closeAgain.status, 200)

    const afterClose = await call(base, 'GET', `/ultra/events?sinceId=${cursor.data.maxId}&limit=500`, u2Headers)
    assert.equal(afterClose.status, 200)
    assert.equal(afterClose.data.items.length, 2)
    assert.ok(afterClose.data.items.every((event) => event.eventType === 'track.retire'))

    const second = await call(base, 'POST', '/ultra/discussions', ownerHeaders, {
      projectId,
      name: '成员移除组',
      ultraAssistantId: 'asst-1',
      ultraResponsibility: '负责统筹',
      members: [
        { memberKind: 'human', accountId: 'ultra-u2', responsibility: '负责验收' },
        { memberKind: 'assistant', accountId: 'asst-2', responsibility: '负责实现' },
      ],
    })
    assert.equal(second.status, 201)
    const secondId = second.data.discussionId
    for (const assistantId of ['asst-1', 'asst-2']) {
      const ready = await call(base, 'POST', `/ultra/discussions/${secondId}/members/${assistantId}/ready`, u2Headers, {
        trackId: `track2-${assistantId}`,
      })
      assert.equal(ready.status, 200)
    }
    const removedAssistant = await call(base, 'DELETE', `/ultra/discussions/${secondId}/members/asst-2`, ownerHeaders)
    assert.equal(removedAssistant.status, 204)
    const allEvents = await call(base, 'GET', '/ultra/events?sinceId=0&limit=500', u2Headers)
    const memberRemovedEvent = allEvents.data.items.find(
      (event) => event.eventType === 'track.retire' && JSON.parse(event.content).reason === 'member_removed',
    )
    assert.ok(memberRemovedEvent)
    const closeSecond = await call(base, 'POST', `/ultra/discussions/${secondId}/close`, ownerHeaders)
    assert.equal(closeSecond.status, 200)

    const deleted = await call(base, 'DELETE', `/projects/${projectId}/assistants/asst-1`, ownerHeaders)
    assert.equal(deleted.status, 204)
  } finally {
    await running.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

async function register(base: string, accountId: string, displayName: string): Promise<{ accountId: string; accountToken: string }> {
  const response = await fetch(`${base}/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ accountId, password: Buffer.from(PASSWORD, 'utf8').toString('base64'), displayName }),
  })
  const body = await response.json()
  assert.equal(response.status, 201, JSON.stringify(body))
  return { accountId: body.account.accountId, accountToken: body.accountToken }
}

async function sign(base: string, account: { accountId: string; accountToken: string }): Promise<Record<string, string>> {
  const response = await fetch(`${base}/auth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(account),
  })
  const body = await response.json()
  assert.equal(response.status, 200, JSON.stringify(body))
  return body.headers
}

async function uploadFile(
  base: string,
  headers: Record<string, string>,
  fileName: string,
  content: string,
): Promise<{ status: number; data: any }> {
  const response = await fetch(`${base}/files`, {
    method: 'POST',
    headers: {
      ...headers,
      'content-type': 'application/octet-stream',
      'x-file-name': encodeURIComponent(fileName),
    },
    body: Buffer.from(content),
  })
  const text = await response.text()
  return { status: response.status, data: text === '' ? undefined : JSON.parse(text) }
}

async function call(
  base: string,
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: unknown,
): Promise<{ status: number; data: any }> {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...headers,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  let data: any
  try {
    data = text === '' ? undefined : JSON.parse(text)
  } catch {
    data = text
  }
  return { status: response.status, data }
}
