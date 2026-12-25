/** Ultra discussion-group surface: SDK calls over the Teamwork endpoint table. */

import type { CastboardTransport } from './transport.ts'
import { castboardOk, type CastboardFail, type CastboardResult } from './result.ts'
import type {
  CastboardAssistant,
  CastboardAssistantQuery,
  CastboardAssistantReport,
  CastboardAssistantReportInput,
  CastboardDiscussion,
  CastboardDiscussionCreateInput,
  CastboardDiscussionEvent,
  CastboardDiscussionEventIncrement,
  CastboardDiscussionEventQuery,
  CastboardDiscussionMember,
  CastboardDiscussionMemberFailedInput,
  CastboardDiscussionMemberInput,
  CastboardDiscussionMemberQuery,
  CastboardDiscussionMemberReadyInput,
  CastboardDiscussionMemberUpdateInput,
  CastboardDiscussionMessageInput,
  CastboardDiscussionMessageQuery,
  CastboardDiscussionQuery,
  CastboardProjectAssistant,
  CastboardProjectAssistantAddInput,
  CastboardProjectAssistantQuery,
  CastboardProjectAssistantUpdateInput,
  CastboardTeamworkPage,
} from './types.ts'
import { normalizePage, pageParams } from './teamwork/shared.ts'
import { pick, toAccount, toProjectId } from './wire.ts'

const MESSAGE_KEYS = [
  'eventId',
  'author',
  'authorType',
  'receiver',
  'receiverType',
  'content',
  'attachments',
] as const

function toId(value: unknown, field: string): { ok: true; value: string } | { ok: false; fail: CastboardFail } {
  if (typeof value !== 'string' || value.trim() === '' || value.trim().length > 100) {
    return {
      ok: false,
      fail: {
        ok: false,
        status: 400,
        code: 'invalid_request',
        reason: `${field} 必须是 1..100 个字符的非空字符串`,
        field,
      },
    }
  }
  return { ok: true, value: value.trim() }
}

function normalizeEventIncrement(
  data: CastboardDiscussionEventIncrement | CastboardDiscussionEvent[] | null,
  sinceId: number,
  limit: number,
): CastboardDiscussionEventIncrement {
  if (Array.isArray(data)) {
    return {
      items: data,
      nextSinceId: data.length === 0 ? sinceId : data[data.length - 1]!.id,
      hasMore: data.length >= limit,
    }
  }
  const items = Array.isArray(data?.items) ? data.items : []
  return {
    items,
    nextSinceId: typeof data?.nextSinceId === 'number' ? data.nextSinceId : sinceId,
    hasMore: data?.hasMore === true,
  }
}

export class CastboardUltraAssistantApi {
  private readonly transport: CastboardTransport

  constructor(transport: CastboardTransport) {
    this.transport = transport
  }

  /** POST `/ultra/assistants/report`: report this instance's local assistants. */
  async report(input: CastboardAssistantReportInput): Promise<CastboardResult<CastboardAssistantReport>> {
    const instance = toId(input.instance, 'instance')
    if (!instance.ok) return instance.fail
    const body = pick({ ...input, instance: instance.value }, ['instance', 'assistants'])
    return this.transport.call<CastboardAssistantReport>('ultraAssistantReport', {}, { body })
  }

  /** GET `/ultra/assistants`: assistant directory page. */
  async list(query: CastboardAssistantQuery = {}): Promise<CastboardResult<CastboardTeamworkPage<CastboardAssistant>>> {
    const { pageNum, pageSize } = pageParams(query)
    if (query.projectId !== undefined) {
      const projectId = toProjectId(query.projectId)
      if (!projectId.ok) return projectId.fail
    }
    const result = await this.transport.call<unknown>('ultraAssistantList', {}, {
      query: {
        pageNum,
        pageSize,
        mine: query.mine,
        projectId: query.projectId,
        status: query.status,
      },
    })
    if (!result.ok) return result
    return castboardOk(result.status, normalizePage<CastboardAssistant>(result.data, { pageNum, pageSize }))
  }
}

export class CastboardProjectAssistantApi {
  private readonly transport: CastboardTransport

  constructor(transport: CastboardTransport) {
    this.transport = transport
  }

  async list(
    projectId: number | string,
    query: CastboardProjectAssistantQuery = {},
  ): Promise<CastboardResult<CastboardTeamworkPage<CastboardProjectAssistant>>> {
    const id = toProjectId(projectId)
    if (!id.ok) return id.fail
    const { pageNum, pageSize } = pageParams(query)
    const result = await this.transport.call<unknown>('projectAssistantList', { id: id.value }, {
      query: { pageNum, pageSize },
    })
    if (!result.ok) return result
    return castboardOk(result.status, normalizePage<CastboardProjectAssistant>(result.data, { pageNum, pageSize }))
  }

  async add(
    projectId: number | string,
    input: CastboardProjectAssistantAddInput,
  ): Promise<CastboardResult<CastboardProjectAssistant>> {
    const id = toProjectId(projectId)
    if (!id.ok) return id.fail
    const assistant = toId(input.assistantId, 'assistantId')
    if (!assistant.ok) return assistant.fail
    const body = pick({ ...input, assistantId: assistant.value }, ['assistantId', 'summary', 'capabilities'])
    return this.transport.call<CastboardProjectAssistant>('projectAssistantAdd', { id: id.value }, { body })
  }

  async update(
    projectId: number | string,
    assistantId: string,
    input: CastboardProjectAssistantUpdateInput,
  ): Promise<CastboardResult<CastboardProjectAssistant>> {
    const id = toProjectId(projectId)
    if (!id.ok) return id.fail
    const assistant = toId(assistantId, 'assistantId')
    if (!assistant.ok) return assistant.fail
    const body = pick(input as unknown as Record<string, unknown>, ['summary', 'capabilities'])
    return this.transport.call<CastboardProjectAssistant>(
      'projectAssistantUpdate',
      { id: id.value, assistantId: assistant.value },
      { body },
    )
  }

  async remove(projectId: number | string, assistantId: string): Promise<CastboardResult<void>> {
    const id = toProjectId(projectId)
    if (!id.ok) return id.fail
    const assistant = toId(assistantId, 'assistantId')
    if (!assistant.ok) return assistant.fail
    return this.transport.call<void>('projectAssistantRemove', {
      id: id.value,
      assistantId: assistant.value,
    })
  }
}

export class CastboardUltraDiscussionApi {
  private readonly transport: CastboardTransport

  constructor(transport: CastboardTransport) {
    this.transport = transport
  }

  async create(input: CastboardDiscussionCreateInput): Promise<CastboardResult<CastboardDiscussion>> {
    const projectId = toProjectId(input.projectId)
    if (!projectId.ok) return projectId.fail
    const ultraAssistantId = toId(input.ultraAssistantId, 'ultraAssistantId')
    if (!ultraAssistantId.ok) return ultraAssistantId.fail
    const body = pick({ ...input, projectId: projectId.value, ultraAssistantId: ultraAssistantId.value }, [
      'projectId',
      'name',
      'ultraAssistantId',
      'ultraResponsibility',
      'members',
    ])
    return this.transport.call<CastboardDiscussion>('ultraDiscussionCreate', {}, { body })
  }

  async list(query: CastboardDiscussionQuery = {}): Promise<CastboardResult<CastboardTeamworkPage<CastboardDiscussion>>> {
    if (query.projectId !== undefined) {
      const projectId = toProjectId(query.projectId)
      if (!projectId.ok) return projectId.fail
    }
    const { pageNum, pageSize } = pageParams(query)
    const result = await this.transport.call<unknown>('ultraDiscussionList', {}, {
      query: {
        pageNum,
        pageSize,
        projectId: query.projectId,
        mine: query.mine,
        status: query.status,
      },
    })
    if (!result.ok) return result
    return castboardOk(result.status, normalizePage<CastboardDiscussion>(result.data, { pageNum, pageSize }))
  }

  async get(discussionId: string): Promise<CastboardResult<CastboardDiscussion>> {
    const id = toId(discussionId, 'discussionId')
    if (!id.ok) return id.fail
    return this.transport.call<CastboardDiscussion>('ultraDiscussionDetail', { discussionId: id.value })
  }

  async close(discussionId: string): Promise<CastboardResult<CastboardDiscussion>> {
    const id = toId(discussionId, 'discussionId')
    if (!id.ok) return id.fail
    return this.transport.call<CastboardDiscussion>('ultraDiscussionClose', { discussionId: id.value })
  }
}

export class CastboardUltraDiscussionMemberApi {
  private readonly transport: CastboardTransport

  constructor(transport: CastboardTransport) {
    this.transport = transport
  }

  async list(
    discussionId: string,
    query: CastboardDiscussionMemberQuery = {},
  ): Promise<CastboardResult<CastboardTeamworkPage<CastboardDiscussionMember>>> {
    const id = toId(discussionId, 'discussionId')
    if (!id.ok) return id.fail
    const { pageNum, pageSize } = pageParams(query)
    const result = await this.transport.call<unknown>('ultraDiscussionMemberList', { discussionId: id.value }, {
      query: {
        pageNum,
        pageSize,
        memberKind: query.memberKind,
        status: query.status,
      },
    })
    if (!result.ok) return result
    return castboardOk(
      result.status,
      normalizePage<CastboardDiscussionMember>(result.data, { pageNum, pageSize }),
    )
  }

  async add(
    discussionId: string,
    input: { members: CastboardDiscussionMemberInput[] },
  ): Promise<CastboardResult<{ members: CastboardDiscussionMember[] }>> {
    const id = toId(discussionId, 'discussionId')
    if (!id.ok) return id.fail
    const result = await this.transport.call<{ members: CastboardDiscussionMember[] }>(
      'ultraDiscussionMemberAdd',
      { discussionId: id.value },
      { body: { members: input.members } },
    )
    if (!result.ok) return result
    return castboardOk(result.status, { members: Array.isArray(result.data?.members) ? result.data.members : [] })
  }

  async update(
    discussionId: string,
    accountId: string,
    input: CastboardDiscussionMemberUpdateInput,
  ): Promise<CastboardResult<CastboardDiscussionMember>> {
    const id = toId(discussionId, 'discussionId')
    if (!id.ok) return id.fail
    const account = toAccount(accountId, 'accountId', '成员账号不能为空')
    if (!account.ok) return account.fail
    return this.transport.call<CastboardDiscussionMember>(
      'ultraDiscussionMemberUpdate',
      { discussionId: id.value, accountId: account.value },
      { body: { responsibility: input.responsibility } },
    )
  }

  async remove(discussionId: string, accountId: string): Promise<CastboardResult<void>> {
    const id = toId(discussionId, 'discussionId')
    if (!id.ok) return id.fail
    const account = toAccount(accountId, 'accountId', '成员账号不能为空')
    if (!account.ok) return account.fail
    return this.transport.call<void>('ultraDiscussionMemberRemove', {
      discussionId: id.value,
      accountId: account.value,
    })
  }

  async ready(
    discussionId: string,
    accountId: string,
    input: CastboardDiscussionMemberReadyInput,
  ): Promise<CastboardResult<CastboardDiscussionMember>> {
    const id = toId(discussionId, 'discussionId')
    if (!id.ok) return id.fail
    const account = toAccount(accountId, 'accountId', '成员账号不能为空')
    if (!account.ok) return account.fail
    const trackId = toId(input.trackId, 'trackId')
    if (!trackId.ok) return trackId.fail
    return this.transport.call<CastboardDiscussionMember>(
      'ultraDiscussionMemberReady',
      { discussionId: id.value, accountId: account.value },
      { body: { trackId: trackId.value } },
    )
  }

  async failed(
    discussionId: string,
    accountId: string,
    input: CastboardDiscussionMemberFailedInput,
  ): Promise<CastboardResult<CastboardDiscussionMember>> {
    const id = toId(discussionId, 'discussionId')
    if (!id.ok) return id.fail
    const account = toAccount(accountId, 'accountId', '成员账号不能为空')
    if (!account.ok) return account.fail
    return this.transport.call<CastboardDiscussionMember>(
      'ultraDiscussionMemberFailed',
      { discussionId: id.value, accountId: account.value },
      { body: { error: input.error } },
    )
  }
}

export class CastboardUltraMessageApi {
  private readonly transport: CastboardTransport

  constructor(transport: CastboardTransport) {
    this.transport = transport
  }

  async send(
    discussionId: string,
    input: CastboardDiscussionMessageInput,
  ): Promise<CastboardResult<CastboardDiscussionEvent>> {
    const id = toId(discussionId, 'discussionId')
    if (!id.ok) return id.fail
    const body = pick(input as unknown as Record<string, unknown>, MESSAGE_KEYS)
    return this.transport.call<CastboardDiscussionEvent>('ultraMessageSend', { discussionId: id.value }, { body })
  }

  async list(
    discussionId: string,
    query: CastboardDiscussionMessageQuery = {},
  ): Promise<CastboardResult<CastboardTeamworkPage<CastboardDiscussionEvent>>> {
    const id = toId(discussionId, 'discussionId')
    if (!id.ok) return id.fail
    const { pageNum, pageSize } = pageParams(query)
    const result = await this.transport.call<unknown>('ultraMessageList', { discussionId: id.value }, {
      query: { pageNum, pageSize },
    })
    if (!result.ok) return result
    return castboardOk(result.status, normalizePage<CastboardDiscussionEvent>(result.data, { pageNum, pageSize }))
  }
}

export class CastboardUltraEventApi {
  private readonly transport: CastboardTransport

  constructor(transport: CastboardTransport) {
    this.transport = transport
  }

  async list(query: CastboardDiscussionEventQuery = {}): Promise<CastboardResult<CastboardDiscussionEventIncrement>> {
    const rawLimit = typeof query.limit === 'number' && Number.isFinite(query.limit)
      ? Math.floor(query.limit)
      : 500
    const limit = rawLimit < 1 ? 500 : rawLimit > 2000 ? 2000 : rawLimit
    const sinceId = typeof query.sinceId === 'number' && Number.isFinite(query.sinceId) && query.sinceId > 0
      ? Math.floor(query.sinceId)
      : 0
    const result = await this.transport.call<CastboardDiscussionEventIncrement | CastboardDiscussionEvent[] | null>(
      'ultraEventList',
      {},
      { query: { sinceId, limit } },
    )
    if (!result.ok) return result
    return castboardOk(result.status, normalizeEventIncrement(result.data, sinceId, limit))
  }

  async cursor(): Promise<CastboardResult<number>> {
    const result = await this.transport.call<{ maxId?: number } | number>('ultraEventCursor')
    if (!result.ok) return result
    const raw = typeof result.data === 'number' ? result.data : result.data?.maxId
    const value = typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0
    return castboardOk(result.status, value)
  }
}

export class CastboardUltraApi {
  readonly assistant: CastboardUltraAssistantApi
  readonly projectAssistant: CastboardProjectAssistantApi
  readonly discussion: CastboardUltraDiscussionApi
  readonly discussionMember: CastboardUltraDiscussionMemberApi
  readonly message: CastboardUltraMessageApi
  readonly event: CastboardUltraEventApi

  constructor(transport: CastboardTransport) {
    this.assistant = new CastboardUltraAssistantApi(transport)
    this.projectAssistant = new CastboardProjectAssistantApi(transport)
    this.discussion = new CastboardUltraDiscussionApi(transport)
    this.discussionMember = new CastboardUltraDiscussionMemberApi(transport)
    this.message = new CastboardUltraMessageApi(transport)
    this.event = new CastboardUltraEventApi(transport)
  }
}
