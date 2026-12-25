/**
 * Project and member business layer (B1–B10).
 *
 * Invariants:
 *  - Each project has exactly one owner (enforced by a partial unique index in the DB)
 *  - The owner of a `public` project must be leader/administrator; `private` has no such restriction
 *  - `private` member limit is configurable (default 5)
 *  - `archived` projects are read-only (only status may be changed to restore)
 *  - Before deleting a project, issue count must be 0
 */
import type { DatabaseSync } from 'node:sqlite'
import { errors, nowIso } from '../../errors.ts'
import type { CurrentUser } from '../../current-user.ts'
import type { AccountService } from '../account/service.ts'
import type { AccountVo } from '../account/mapper.ts'
import { normalizePage, normalizePageSize } from '../account/service.ts'
import type { AssistantService } from '../assistant/service.ts'
import {
  ProjectMapper,
  toMemberVo,
  toProjectAssistantVo,
  type MemberKind,
  type MemberVo,
  type ProjectAssistantVo,
  type ProjectDetailVo,
  type ProjectRole,
  type ProjectStatus,
  type Visibility,
} from './mapper.ts'

export interface ProjectServiceDeps {
  db: DatabaseSync
  privateMemberLimit: number
  accounts: Pick<AccountService, 'list'>
  assistants: Pick<AssistantService, 'findById'>
}

const NAME_MAX = 100
const DESC_MAX = 2000

export class ProjectService {
  private readonly mapper: ProjectMapper

  constructor(private readonly deps: ProjectServiceDeps) {
    this.mapper = new ProjectMapper(deps.db)
  }

  private isAdmin(user: CurrentUser): boolean {
    return user.globalRole === 'administrator'
  }

  private canCreatePublic(user: CurrentUser): boolean {
    return user.globalRole === 'administrator' || user.globalRole === 'leader'
  }

  private requireVisible(user: CurrentUser, projectId: number) {
    const project = this.mapper.findById(projectId)
    if (!project) throw errors.projectNotFound(projectId)
    if (this.isAdmin(user)) return { project, member: undefined as ReturnType<ProjectMapper['findMember']> }
    const member = this.mapper.findHumanMember(projectId, user.accountId)
    if (!member) throw errors.projectNotFound(projectId)
    return { project, member }
  }

  private requireOwner(user: CurrentUser, projectId: number) {
    const ctx = this.requireVisible(user, projectId)
    if (this.isAdmin(user)) return ctx
    if (ctx.member?.role !== 'owner') throw errors.forbidden('需要项目 owner 或 administrator')
    return ctx
  }

  /** Member management write path: a global leader does not need to be a project member first. */
  private requireMemberManager(user: CurrentUser, projectId: number) {
    if (user.globalRole === 'leader' && !this.isAdmin(user)) {
      const project = this.mapper.findById(projectId)
      if (!project) throw errors.projectNotFound(projectId)
      return { project, member: this.mapper.findHumanMember(projectId, user.accountId) }
    }
    return this.requireVisible(user, projectId)
  }

  // ── B1 / B2 ────────────────────────────────────────────────
  list(user: CurrentUser, query: {
    keyword?: unknown
    includeArchived?: unknown
    pageNum?: unknown
    pageSize?: unknown
    mine?: unknown
    sort?: unknown
  }) {
    const pageNum = normalizePage(query.pageNum)
    const pageSize = normalizePageSize(query.pageSize)
    const keyword = typeof query.keyword === 'string' && query.keyword.trim() ? query.keyword.trim() : null
    const includeArchived = query.includeArchived === true || query.includeArchived === 'true'
    const mine = query.mine === true || query.mine === 'true' || query.mine === '1'
    const sort = query.sort === 'name' ? 'name' : 'updated'
    const accountId = mine || !this.isAdmin(user) ? user.accountId : null
    const { total, items } = this.mapper.list({ accountId, keyword, includeArchived, pageNum, pageSize, sort })
    return { total, pageNum, pageSize, items }
  }

  mine(user: CurrentUser, query: { includeArchived?: unknown }) {
    const includeArchived = query.includeArchived === true || query.includeArchived === 'true'
    return this.mapper.mine(user.accountId, includeArchived)
  }

  // ── B3 ─────────────────────────────────────────────────────
  detail(user: CurrentUser, projectId: number): ProjectDetailVo {
    this.assertVisible(user, projectId)
    const project = this.mapper.findById(projectId)!
    return { ...project, members: this.mapper.members(projectId).map(toMemberVo) }
  }

  // ── B4 ─────────────────────────────────────────────────────
  create(user: CurrentUser, body: { name?: unknown; visibility?: unknown; description?: unknown }): ProjectDetailVo {
    const name = normalizeName(body.name)
    const visibility = normalizeVisibility(body.visibility) ?? 'public'
    const description = normalizeDescription(body.description)

    if (visibility === 'public' && !this.canCreatePublic(user)) {
      throw errors.publicProjectRequiresLeader()
    }
    if (this.mapper.findByName(name)) throw errors.projectNameExists()

    const at = nowIso()
    this.deps.db.exec('BEGIN IMMEDIATE')
    let id: number
    try {
      id = this.mapper.insert({ name, visibility, description, createdBy: user.accountId, now: at })
      this.mapper.upsertMember(id, user.accountId, 'owner', at)
      this.deps.db.exec('COMMIT')
    } catch (err) {
      this.deps.db.exec('ROLLBACK')
      if (String(err).includes('UNIQUE')) throw errors.projectNameExists()
      throw err
    }
    return this.detail(user, id)
  }

  // ── B5 ─────────────────────────────────────────────────────
  update(user: CurrentUser, projectId: number, body: { name?: unknown; description?: unknown; visibility?: unknown; status?: unknown }): ProjectDetailVo {
    const { project } = this.requireOwner(user, projectId)

    const patch: { name?: string; description?: string | null; visibility?: Visibility; status?: ProjectStatus } = {}
    if (body.name !== undefined) patch.name = normalizeName(body.name)
    if (body.description !== undefined) patch.description = normalizeDescription(body.description)
    if (body.visibility !== undefined) patch.visibility = normalizeVisibility(body.visibility, true)!
    if (body.status !== undefined) patch.status = normalizeStatus(body.status)

    // Archived projects are read-only: only status may change
    if (project.status === 'archived') {
      const onlyStatus = Object.keys(patch).every((k) => k === 'status')
      if (!onlyStatus) throw errors.projectArchived()
    }

    if (patch.visibility === 'private' && project.visibility !== 'private') {
      const current = this.mapper.memberCount(projectId)
      if (current > this.deps.privateMemberLimit) {
        throw errors.cannotShrinkToPrivate(current, this.deps.privateMemberLimit)
      }
    }
    if (patch.visibility === 'public' && project.visibility !== 'public') {
      const owner = this.mapper.findById(projectId)?.owner ?? null
      if (!owner || !this.ownerIsLeaderOrAdmin(owner)) throw errors.cannotPublish(owner)
    }
    if (patch.name && patch.name !== project.name && this.mapper.findByName(patch.name)) {
      throw errors.projectNameExists()
    }

    this.mapper.update(projectId, patch, nowIso())
    return this.detail(user, projectId)
  }

  // ── B6 ─────────────────────────────────────────────────────
  remove(user: CurrentUser, projectId: number): void {
    const { project } = this.requireOwner(user, projectId)
    void project
    const issues = this.mapper.issueCount(projectId)
    if (issues > 0) throw errors.projectHasIssues(issues)
    const discussions = this.mapper.discussionCount(projectId)
    if (discussions > 0) throw errors.projectHasDiscussions(discussions)
    this.mapper.remove(projectId)
  }

  // ── B7 ─────────────────────────────────────────────────────
  assertVisible(user: CurrentUser, projectId: number): void {
    if (!this.canViewProject(user, projectId)) throw errors.projectNotFound(projectId)
  }

  canViewProject(user: CurrentUser, projectId: number): boolean {
    const project = this.mapper.findById(projectId)
    if (!project) return false
    return this.isAdmin(user) || user.globalRole === 'leader'
      || this.mapper.findHumanMember(projectId, user.accountId) !== undefined
  }

  isProjectAssistant(projectId: number, assistantId: string): boolean {
    return this.mapper.isProjectAssistant(projectId, assistantId)
  }

  hasMember(projectId: number, accountId: string): boolean {
    return this.mapper.findMember(projectId, accountId) !== undefined
  }

  members(
    user: CurrentUser,
    projectId: number,
    query: { pageNum?: unknown; pageSize?: unknown; memberKind?: unknown } = {},
  ): { total: number; pageNum: number; pageSize: number; items: MemberVo[] } {
    this.assertVisible(user, projectId)
    const pageNum = normalizePage(query.pageNum)
    const pageSize = normalizePageSize(query.pageSize)
    const memberKind = query.memberKind === undefined || query.memberKind === null || query.memberKind === ''
      ? undefined
      : query.memberKind
    if (memberKind !== undefined && memberKind !== 'human' && memberKind !== 'assistant') {
      throw errors.invalidRequest('memberKind 只能是 human / assistant', { field: 'memberKind' })
    }
    const { total, items } = this.mapper.membersPage(projectId, {
      pageNum,
      pageSize,
      ...(memberKind === undefined ? {} : { memberKind: memberKind as MemberKind }),
    })
    return { total, pageNum, pageSize, items: items.map(toMemberVo) }
  }

  projectAssistants(
    user: CurrentUser,
    projectId: number,
    query: { pageNum?: unknown; pageSize?: unknown } = {},
  ): { total: number; pageNum: number; pageSize: number; items: ProjectAssistantVo[] } {
    this.assertVisible(user, projectId)
    const pageNum = normalizePage(query.pageNum)
    const pageSize = normalizePageSize(query.pageSize)
    const { total, items } = this.mapper.projectAssistantsPage(projectId, { pageNum, pageSize })
    return { total, pageNum, pageSize, items: items.map(toProjectAssistantVo) }
  }

  /** Member management eligibility: global administrator / leader, or project owner / manager. */
  canManageMembers(user: CurrentUser, projectId: number): boolean {
    const project = this.mapper.findById(projectId)
    if (!project) return false
    if (this.isAdmin(user) || user.globalRole === 'leader') return true
    const member = this.mapper.findHumanMember(projectId, user.accountId)
    return member?.role === 'owner' || member?.role === 'manager'
  }

  /** Member search: reuse the account directory's fuzzy query and return only the fields the member picker needs. */
  searchAccounts(
    user: CurrentUser,
    projectId: number,
    keyword: string,
    limit = 20,
  ): Array<Pick<AccountVo, 'accountId' | 'displayName' | 'globalRole'>> {
    if (!this.canManageMembers(user, projectId)) throw errors.forbidden('需要 owner / manager / administrator / leader')
    const q = keyword.trim()
    if (q === '') return []
    return this.deps.accounts.list(q, 1, limit).items.map(({ accountId, displayName, globalRole }) => ({
      accountId,
      displayName,
      globalRole,
    }))
  }

  // ── B8 ─────────────────────────────────────────────────────
  addMember(
    user: CurrentUser,
    projectId: number,
    body: { memberKind?: unknown; accountId?: unknown; role?: unknown; summary?: unknown; capabilities?: unknown },
  ): MemberVo {
    const { project, member } = this.requireMemberManager(user, projectId)
    if (!this.isAdmin(user) && member?.role === 'member') throw errors.forbidden('需要 owner / manager / administrator')
    if (project.status === 'archived') throw errors.projectArchived()

    if (typeof body.accountId !== 'string' || !body.accountId) throw errors.invalidRequest('缺少 accountId')
    const targetId = body.accountId
    const memberKind = normalizeMemberKind(body.memberKind)
    const role = normalizeMemberRole(body.role)
    if (memberKind === 'assistant' && role !== 'member') {
      throw errors.invalidRole()
    }

    const target = this.mapper.findMember(projectId, targetId)
    if (target && target.memberKind !== memberKind) {
      throw errors.invalidRequest('accountId 已作为另一种成员类型存在', { field: 'accountId' })
    }
    if (target?.role === 'owner') throw errors.ownerRoleImmutable()

    if (memberKind === 'assistant') {
      const assistant = this.deps.assistants.findById(targetId)
      if (!assistant) throw errors.assistantNotFound(targetId)
      if (assistant.status !== 'active') throw errors.assistantNotFound(targetId)
    } else if (!this.accountExists(targetId)) {
      throw errors.accountNotFound(targetId)
    }

    const summary = memberKind === 'assistant' && body.summary !== undefined ? normalizeSummary(body.summary) : undefined
    const capabilities = memberKind === 'assistant' ? normalizeCapabilities(body.capabilities) : undefined
    if (memberKind === 'human' && (body.summary !== undefined || body.capabilities !== undefined)) {
      throw errors.invalidRequest('summary/capabilities 只允许 assistant 成员', { field: 'memberKind' })
    }

    if (member?.role === 'manager' && role === 'manager') throw errors.forbidden('项目 manager 只能授予 member')

    const existing = target !== undefined
    if (!existing && project.visibility === 'private') {
      const current = this.mapper.memberCount(projectId)
      if (current >= this.deps.privateMemberLimit) {
        throw errors.projectMemberLimit(this.deps.privateMemberLimit, current)
      }
    }

    this.deps.db.exec('BEGIN IMMEDIATE')
    try {
      // Re-check the quota inside the transaction (concurrent adds may exceed the limit)
      if (!existing && project.visibility === 'private') {
        const current = this.mapper.memberCount(projectId)
        if (current >= this.deps.privateMemberLimit) {
          throw errors.projectMemberLimit(this.deps.privateMemberLimit, current)
        }
      }
      this.mapper.upsertMember(projectId, targetId, role, nowIso(), {
        memberKind,
        ...(memberKind === 'assistant'
          ? {
              ...(summary === undefined ? {} : { summary }),
              ...(capabilities === undefined ? {} : { capabilities }),
            }
          : {}),
      })
      this.deps.db.exec('COMMIT')
    } catch (err) {
      this.deps.db.exec('ROLLBACK')
      throw err
    }
    return toMemberVo(this.mapper.findMember(projectId, targetId)!)
  }

  memberUpdate(
    user: CurrentUser,
    projectId: number,
    accountId: string,
    body: { summary?: unknown; capabilities?: unknown },
  ): MemberVo {
    const { project, member } = this.requireMemberManager(user, projectId)
    if (!this.isAdmin(user) && member?.role === 'member') throw errors.forbidden('需要 owner / manager / administrator')
    if (project.status === 'archived') throw errors.projectArchived()
    const target = this.mapper.findMember(projectId, accountId)
    if (!target) throw errors.memberNotFound(accountId)
    if (target.memberKind !== 'assistant') throw errors.invalidRequest('只允许修改 assistant 成员', { field: 'memberKind' })
    const summary = normalizeSummary(body.summary)
    const capabilities = normalizeCapabilities(body.capabilities)
    if (body.summary === undefined && body.capabilities === undefined) {
      throw errors.invalidRequest('至少提供 summary 或 capabilities')
    }
    this.mapper.upsertMember(projectId, accountId, 'member', nowIso(), {
      memberKind: 'assistant',
      ...(body.summary === undefined ? {} : { summary }),
      ...(body.capabilities === undefined ? {} : { capabilities }),
    })
    return toMemberVo(this.mapper.findMember(projectId, accountId)!)
  }

  addAssistant(
    user: CurrentUser,
    projectId: number,
    body: { assistantId?: unknown; summary?: unknown; capabilities?: unknown },
  ): ProjectAssistantVo {
    if (typeof body.assistantId !== 'string' || !body.assistantId) {
      throw errors.invalidRequest('缺少 assistantId', { field: 'assistantId' })
    }
    const member = this.addMember(user, projectId, {
      memberKind: 'assistant',
      accountId: body.assistantId,
      role: 'member',
      summary: body.summary,
      capabilities: body.capabilities,
    })
    void member
    return toProjectAssistantVo(this.mapper.findProjectAssistant(projectId, body.assistantId)!)
  }

  updateAssistant(
    user: CurrentUser,
    projectId: number,
    assistantId: string,
    body: { summary?: unknown; capabilities?: unknown },
  ): ProjectAssistantVo {
    this.memberUpdate(user, projectId, assistantId, body)
    return toProjectAssistantVo(this.mapper.findProjectAssistant(projectId, assistantId)!)
  }

  removeAssistant(user: CurrentUser, projectId: number, assistantId: string): void {
    const target = this.mapper.findMember(projectId, assistantId)
    if (!target || target.memberKind !== 'assistant') throw errors.memberNotFound(assistantId)
    this.removeMember(user, projectId, assistantId)
  }

  // ── B9 ─────────────────────────────────────────────────────
  removeMember(user: CurrentUser, projectId: number, targetAccountId: string): void {
    const { project, member } = this.requireMemberManager(user, projectId)
    if (project.status === 'archived') throw errors.projectArchived()

    const target = this.mapper.findMember(projectId, targetAccountId)
    if (!target) throw errors.memberNotFound(targetAccountId)
    if (target.role === 'owner') throw errors.ownerCannotBeRemoved()

    if (!this.isAdmin(user) && user.globalRole !== 'leader') {
      if (member?.role === 'manager' && target.role !== 'member') {
        throw errors.forbidden('项目 manager 只能移除 member')
      }
      if (member?.role !== 'owner' && member?.role !== 'manager') {
        throw errors.forbidden('需要 owner / manager / administrator / leader')
      }
    }
    if (target.memberKind === 'assistant') {
      const discussionId = this.mapper.hasOpenDiscussionForAssistant(projectId, targetAccountId)
      if (discussionId) throw errors.discussionReferenceConflict(discussionId)
    }
    this.mapper.removeMember(projectId, targetAccountId)
  }

  // ── B10 ────────────────────────────────────────────────────
  transferOwner(user: CurrentUser, projectId: number, body: { accountId?: unknown }): ProjectDetailVo {
    const { project, member } = this.requireVisible(user, projectId)
    if (project.status === 'archived') throw errors.projectArchived()
    if (!this.isAdmin(user) && member?.role !== 'owner') throw errors.ownerTransferForbidden()

    if (typeof body.accountId !== 'string' || !body.accountId) throw errors.invalidRequest('缺少 accountId')
    const next = body.accountId
    if (!this.accountExists(next)) throw errors.accountNotFound(next)

    const currentOwner = project.owner
    if (currentOwner === next) return this.detail(user, projectId) // idempotent

    if (project.visibility === 'public' && !this.ownerIsLeaderOrAdmin(next)) {
      throw errors.ownerMustBeLeader(next)
    }

    this.deps.db.exec('BEGIN IMMEDIATE')
    try {
      this.mapper.transferOwner(projectId, next, nowIso())
      this.deps.db.exec('COMMIT')
    } catch (err) {
      this.deps.db.exec('ROLLBACK')
      throw err
    }
    return this.detail(user, projectId)
  }

  // ── For other modules (demotion checks) ────────────────────
  publicProjectsOwnedBy(accountId: string): string[] {
    return this.mapper.publicProjectsOwnedBy(accountId)
  }

  private accountExists(accountId: string): boolean {
    const row = this.deps.db.prepare('SELECT 1 AS ok FROM dsh_teamwork_account WHERE account_id = ?').get(accountId) as { ok: number } | undefined
    return row !== undefined
  }

  private ownerIsLeaderOrAdmin(accountId: string): boolean {
    const row = this.deps.db
      .prepare(`SELECT global_role AS r FROM dsh_teamwork_account WHERE account_id = ?`)
      .get(accountId) as { r: string } | undefined
    return row?.r === 'leader' || row?.r === 'administrator'
  }
}

// ── Validation + error construction ─────────────────────────
function normalizeName(v: unknown): string {
  if (typeof v !== 'string') throw errors.invalidProjectName('必须是字符串')
  const t = v.trim()
  if (t.length < 1 || t.length > NAME_MAX) throw errors.invalidProjectName(`长度必须是 1..${NAME_MAX}`)
  return t
}

function normalizeDescription(v: unknown): string | null {
  if (v === undefined || v === null) return null
  if (typeof v !== 'string') throw errors.invalidRequest('description 必须是字符串')
  if (v.length > DESC_MAX) throw errors.invalidDescription(DESC_MAX)
  return v
}

function normalizeVisibility(v: unknown, required = false): Visibility | undefined {
  if (v === undefined || v === null) {
    if (required) throw errors.invalidVisibility()
    return undefined
  }
  if (v !== 'public' && v !== 'private') throw errors.invalidVisibility()
  return v
}

function normalizeStatus(v: unknown): ProjectStatus {
  if (v !== 'active' && v !== 'archived') throw errors.invalidRequest('status 只能是 active / archived')
  return v
}

function normalizeMemberRole(v: unknown): ProjectRole {
  if (v === undefined || v === null) return 'member'
  if (v === 'owner') throw errors.ownerRoleNotAssignable()
  if (v !== 'manager' && v !== 'member') throw errors.invalidRole()
  return v
}

function normalizeMemberKind(v: unknown): MemberKind {
  if (v === undefined || v === null || v === '') return 'human'
  if (v !== 'human' && v !== 'assistant') {
    throw errors.invalidRequest('memberKind 只能是 human / assistant', { field: 'memberKind' })
  }
  return v
}

function normalizeSummary(v: unknown): string | null {
  if (v === undefined || v === null) return null
  if (typeof v !== 'string') throw errors.invalidRequest('summary 必须是字符串', { field: 'summary' })
  const text = v.trim()
  if (text.length > 2000) throw errors.invalidRequest('summary 最多 2000 个字符', { field: 'summary' })
  return text === '' ? null : text
}

function normalizeCapabilities(v: unknown): string[] | undefined {
  if (v === undefined) return undefined
  if (!Array.isArray(v)) throw errors.invalidRequest('capabilities 必须是字符串数组', { field: 'capabilities' })
  if (v.length > 50) throw errors.invalidRequest('capabilities 最多 50 项', { field: 'capabilities' })
  const result: string[] = []
  for (const raw of v) {
    if (typeof raw !== 'string') throw errors.invalidRequest('capabilities 必须是字符串数组', { field: 'capabilities' })
    const text = raw.trim()
    if (text === '' || text.length > 100) {
      throw errors.invalidRequest('capabilities 每项必须是 1..100 个字符', { field: 'capabilities' })
    }
    result.push(text)
  }
  return result
}


