/**
 * teamwork.project (B1 / B3–B6 / B8–B10): project management surface (writable).
 *
 * Division with `project.ts` (read-only `projectList` / `projectMembers`):
 *  - This file is the full CRUD for `/projects*` (legacy castboard's `teamwork` group);
 *  - The read-only view is a separate group to keep the `project.list/members` call shape in raw unchanged.
 */

import type { CastboardTransport } from '../transport.ts'
import { castboardFail, castboardOk, type CastboardResult } from '../result.ts'
import {
  isCastboardGlobalRole,
  isCastboardMemberRole,
  isCastboardProjectStatus,
  isCastboardProjectVisibility,
  type CastboardProjectCreateInput,
  type CastboardProjectDetail,
  type CastboardProjectMember,
  type CastboardProjectMemberInput,
  type CastboardProjectMemberPageQuery,
  type CastboardProjectMemberUpdateInput,
  type CastboardProjectPageQuery,
  type CastboardProjectUpdateInput,
  type CastboardAccountOption,
  type CastboardTeamworkPage,
  type CastboardTeamworkProject,
} from '../types.ts'
import { pick, toAccount, toProjectId } from '../wire.ts'
import {
  emptyBodyFail,
  invalidBodyCode,
  mapFailure,
  normalizePage,
  normalizeProjectMemberPage,
  pageOfArray,
  pageParams,
} from './shared.ts'

const CREATE_KEYS = ['name', 'visibility', 'description'] as const
const UPDATE_KEYS = ['name', 'description', 'visibility', 'status'] as const
const MEMBER_KEYS = ['memberKind', 'accountId', 'role', 'summary', 'capabilities'] as const
const MEMBER_UPDATE_KEYS = ['summary', 'capabilities'] as const

export class CastboardTeamworkProjectApi {
  private readonly transport: CastboardTransport

  constructor(transport: CastboardTransport) {
    this.transport = transport
  }

  /** B1 `GET /projects`: projects visible to me (paginated; administrator sees all) */
  async list(query: CastboardProjectPageQuery = {}): Promise<CastboardResult<CastboardTeamworkPage<CastboardTeamworkProject>>> {
    const { pageNum, pageSize } = pageParams(query)
    const result = await this.transport.call<unknown>('teamworkProjectList', {}, {
      query: {
        pageNum,
        pageSize,
        keyword: query.keyword,
        includeArchived: query.includeArchived,
        mine: query.mine,
        sort: query.sort,
      },
    })
    if (!result.ok) return result
    return castboardOk(result.status, normalizePage<CastboardTeamworkProject>(result.data, { pageNum, pageSize }))
  }

  /**
   * B2 `GET /projects/mine`: projects I participate in.
   * The server returns a **bare array** (not paginated); wrap it into `CastboardTeamworkPage` to keep raw's return shape.
   */
  async mine(query: { includeArchived?: boolean } = {}): Promise<CastboardResult<CastboardTeamworkPage<CastboardTeamworkProject>>> {
    const result = await this.transport.call<CastboardTeamworkProject[] | null>('teamworkProjectMine', {}, {
      query: { includeArchived: query.includeArchived },
    })
    if (!result.ok) return result
    return castboardOk(result.status, pageOfArray(Array.isArray(result.data) ? result.data : []))
  }

  /** B3 `GET /projects/{id}`: project detail (includes members; non-members get 404, not 403) */
  async detail(projectId: number | string): Promise<CastboardResult<CastboardProjectDetail>> {
    const id = toProjectId(projectId)
    if (!id.ok) return id.fail
    const result = await this.transport.call<CastboardProjectDetail>('teamworkProjectDetail', { id: id.value })
    if (!result.ok) return mapFailure(result, { 403: 'forbidden', 404: 'project_not_found' })
    const members = Array.isArray(result.data?.members) ? result.data.members : []
    return castboardOk(result.status, { ...result.data, members })
  }

  /**
   * B4 `POST /projects`: create project.
   *
   * **`owner` cannot be specified**: in this protocol owner = creator (`created_by` is also filled by the server).
   * Passing a different `owner` → local `invalid_body` (zero requests), avoiding "assuming we can create on someone's behalf".
   */
  async create(input: CastboardProjectCreateInput & { owner?: string }): Promise<CastboardResult<CastboardProjectDetail>> {
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    if (name === '') {
      return castboardFail({
        status: 400,
        code: 'invalid_project_name',
        reason: '新建项目的 name 不能为空；项目名全局唯一，重名服务端回 409 project_name_exists',
        field: 'name',
      })
    }
    if (input.visibility !== undefined && !isCastboardProjectVisibility(input.visibility)) {
      return castboardFail({
        status: 400,
        code: 'invalid_visibility',
        reason: 'visibility 只能是 public / private',
        field: 'visibility',
      })
    }
    if (input.owner !== undefined) {
      return castboardFail({
        status: 400,
        code: 'invalid_body',
        reason: `本协议的 owner 由创建人决定，不能指定他人（收到 ${input.owner}）：请创建后用 transferOwner()`,
        field: 'owner',
      })
    }
    const body = pick(input as unknown as Record<string, unknown>, CREATE_KEYS)
    const result = await this.transport.call<CastboardProjectDetail>('teamworkProjectCreate', {}, { body })
    if (!result.ok) {
      return mapFailure(result, { 403: 'public_project_requires_leader', 409: 'project_name_exists' })
    }
    const members = Array.isArray(result.data?.members) ? result.data.members : []
    return castboardOk(result.status, { ...result.data, members })
  }

  /** B5 `PUT /projects/{id}`: partial update (omitted fields untouched; after archiving only status may change) */
  async update(
    projectId: number | string,
    input: CastboardProjectUpdateInput,
  ): Promise<CastboardResult<CastboardProjectDetail>> {
    const id = toProjectId(projectId)
    if (!id.ok) return id.fail
    if (input.status !== undefined && !isCastboardProjectStatus(input.status)) {
      return castboardFail({
        status: 400,
        code: 'invalid_status',
        reason: 'status 只能是 active / archived',
        field: 'status',
      })
    }
    if (input.visibility !== undefined && !isCastboardProjectVisibility(input.visibility)) {
      return castboardFail({
        status: 400,
        code: 'invalid_visibility',
        reason: 'visibility 只能是 public / private',
        field: 'visibility',
      })
    }
    const body = pick(input as unknown as Record<string, unknown>, UPDATE_KEYS)
    if (Object.keys(body).length === 0) return emptyBodyFail('teamwork.project.update')
    const result = await this.transport.call<CastboardProjectDetail>('teamworkProjectUpdate', { id: id.value }, { body })
    if (!result.ok) {
      return mapFailure(result, {
        403: 'forbidden',
        404: 'project_not_found',
        409: 'project_archived',
      })
    }
    const members = Array.isArray(result.data?.members) ? result.data.members : []
    return castboardOk(result.status, { ...result.data, members })
  }

  /** B6 `DELETE /projects/{id}`: hard delete (has issues → 409 project_has_issues) */
  async remove(projectId: number | string): Promise<CastboardResult<void>> {
    const id = toProjectId(projectId)
    if (!id.ok) return id.fail
    const result = await this.transport.call<void>('teamworkProjectDelete', { id: id.value })
    if (!result.ok) {
      return mapFailure(result, { 403: 'forbidden', 404: 'project_not_found', 409: 'project_has_issues' })
    }
    return result
  }

  /** B7a `GET /projects/{id}/accounts?q=`: member search (owner/manager/admin/leader) */
  async searchAccounts(
    projectId: number | string,
    keyword: string,
  ): Promise<CastboardResult<CastboardAccountOption[]>> {
    const id = toProjectId(projectId)
    if (!id.ok) return id.fail
    const q = keyword.trim()
    if (q === '') return castboardOk(200, [])
    const result = await this.transport.call<CastboardAccountOption[] | null>(
      'teamworkProjectAccounts',
      { id: id.value },
      { query: { q } },
    )
    if (!result.ok) return mapFailure(result, { 403: 'forbidden', 404: 'project_not_found' })
    return castboardOk(result.status, Array.isArray(result.data) ? result.data : [])
  }

  /** B7 `GET /projects/{id}/members` (paginated human + assistant member list) */
  async members(
    projectId: number | string,
    query: CastboardProjectMemberPageQuery = {},
  ): Promise<CastboardResult<CastboardTeamworkPage<CastboardProjectMember>>> {
    const id = toProjectId(projectId)
    if (!id.ok) return id.fail
    const { pageNum, pageSize } = pageParams(query)
    const result = await this.transport.call<unknown>('projectMembers', { id: id.value }, {
      query: { pageNum, pageSize, memberKind: query.memberKind },
    })
    if (!result.ok) return mapFailure(result, { 403: 'forbidden', 404: 'project_not_found' })
    return castboardOk(result.status, normalizeProjectMemberPage(result.data, { pageNum, pageSize }))
  }

  /** B8 `POST /projects/{id}/members`: add member / change role (upsert; `owner` cannot be granted) */
  async memberAdd(
    projectId: number | string,
    input: CastboardProjectMemberInput,
  ): Promise<CastboardResult<CastboardProjectMember>> {
    const id = toProjectId(projectId)
    if (!id.ok) return id.fail
    const account = toAccount(input.accountId, 'accountId', '成员账号不能为空')
    if (!account.ok) return account.fail
    const memberKind = input.memberKind ?? 'human'
    if (memberKind !== 'human' && memberKind !== 'assistant') {
      return castboardFail({ status: 400, code: 'invalid_body', reason: 'memberKind 只能是 human / assistant', field: 'memberKind' })
    }
    if (input.role !== undefined && !isCastboardMemberRole(input.role)) {
      return castboardFail({ status: 400, code: 'invalid_role', reason: 'role 只能是 manager / member', field: 'role' })
    }
    if ((input.role as string | undefined) === 'owner') {
      return castboardFail({
        status: 400,
        code: 'owner_role_not_assignable',
        reason: 'owner 不能通过成员接口授予（不传默认 member；manager 只能把别人加成 member）',
        field: 'role',
      })
    }
    if (memberKind === 'assistant' && input.role !== undefined && input.role !== 'member') {
      return castboardFail({
        status: 400,
        code: 'invalid_role',
        reason: 'assistant 成员只能是 role=member',
        field: 'role',
      })
    }
    const body = pick(
      {
        ...(memberKind === 'assistant' ? { memberKind } : {}),
        accountId: account.value,
        role: input.role,
        summary: input.summary,
        capabilities: input.capabilities,
      },
      MEMBER_KEYS,
    )
    const result = await this.transport.call<CastboardProjectMember>('teamworkProjectMemberAdd', { id: id.value }, { body })
    if (!result.ok) {
      const mapped = mapFailure(result, {
        403: 'forbidden',
        404: 'project_not_found',
        409: 'project_archived',
      })
      if (mapped.status === 400) return { ...mapped, code: invalidBodyCode(mapped) }
      return mapped
    }
    return result
  }

  /** Update an assistant project member's summary / capabilities (unified member route). */
  async memberUpdate(
    projectId: number | string,
    accountId: string,
    input: CastboardProjectMemberUpdateInput,
  ): Promise<CastboardResult<CastboardProjectMember>> {
    const id = toProjectId(projectId)
    if (!id.ok) return id.fail
    const account = toAccount(accountId, 'accountId', '成员账号不能为空')
    if (!account.ok) return account.fail
    if (input.summary === undefined && input.capabilities === undefined) {
      return emptyBodyFail('memberUpdate')
    }
    const body = pick(input as unknown as Record<string, unknown>, MEMBER_UPDATE_KEYS)
    const result = await this.transport.call<CastboardProjectMember>(
      'teamworkProjectMemberUpdate',
      { id: id.value, accountId: account.value },
      { body },
    )
    if (!result.ok) {
      return mapFailure(result, {
        403: 'forbidden',
        404: 'project_not_found',
        409: 'project_archived',
      })
    }
    return result
  }

  /** B9 `DELETE /projects/{id}/members/{accountId}`: the memberId in the path is the **account**, not members[].id */
  async memberRemove(projectId: number | string, accountId: string): Promise<CastboardResult<void>> {
    const id = toProjectId(projectId)
    if (!id.ok) return id.fail
    const account = toAccount(accountId, 'accountId', '路径里的 memberId 是被移除人的账号，不是 members[].id')
    if (!account.ok) return account.fail
    const result = await this.transport.call<void>('teamworkProjectMemberRemove', {
      id: id.value,
      accountId: account.value,
    })
    if (!result.ok) {
      return mapFailure(result, {
        403: 'forbidden',
        404: 'project_not_found',
        409: 'owner_cannot_be_removed',
      })
    }
    return result
  }

  /** B10 `PUT /projects/{id}/owner`: transfer owner (the old owner becomes manager) */
  async transferOwner(projectId: number | string, accountId: string): Promise<CastboardResult<CastboardProjectDetail>> {
    const id = toProjectId(projectId)
    if (!id.ok) return id.fail
    const account = toAccount(accountId, 'accountId', '目标负责人账号不能为空')
    if (!account.ok) return account.fail
    const result = await this.transport.call<CastboardProjectDetail>('teamworkProjectTransferOwner', { id: id.value }, {
      body: { accountId: account.value },
    })
    if (!result.ok) {
      return mapFailure(result, {
        403: 'owner_transfer_forbidden',
        404: 'account_not_found',
        409: 'owner_must_be_leader',
      })
    }
    const members = Array.isArray(result.data?.members) ? result.data.members : []
    return castboardOk(result.status, { ...result.data, members })
  }

  /** Role management does not need this project; kept as a type outlet for the global role guard (avoids an unused import) */
  static isGlobalRole(value: unknown): boolean {
    return isCastboardGlobalRole(value)
  }
}
