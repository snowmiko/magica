/**
 * Ultra discussion groups, members, messages, and account-level event polling.
 *
 * The service is deliberately self-contained: it owns the four ultra tables,
 * reuses the project assistant table for membership checks, and reuses the
 * existing attachment/file services for message attachments.
 */
import type { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { errors, nowIso } from '../../errors.ts'
import { row, rows } from '../../db/rows.ts'
import type { CurrentUser } from '../../current-user.ts'
import { normalizePage, normalizePageSize } from '../account/service.ts'
import type { AssistantService } from '../assistant/service.ts'
import type { FileService } from '../file/service.ts'
import type { ProjectService } from '../project/service.ts'

export interface DiscussionVo {
  id: number
  discussionId: string
  projectId: number
  name: string
  status: 'pending' | 'ready' | 'active' | 'closed'
  createdBy: string
  createdAt: string
  updatedAt: string
  closedAt: string | null
}

export interface DiscussionMemberVo {
  id: number
  discussionId: string
  memberKind: 'human' | 'assistant'
  accountId: string
  displayName: string | null
  role: 'human' | 'ultraimp' | 'sceneimp'
  responsibility: string
  status: 'pending' | 'ready' | 'failed' | 'left' | null
  instance: string | null
  trackId: string | null
  lastError: string | null
  readyAt: string | null
  createdAt: string
  updatedAt: string
}

export interface DiscussionEventAttachmentVo {
  fileId: string
  fileName: string | null
  role: string
  description: string | null
}

export interface DiscussionEventVo {
  id: number
  eventId: string
  discussionId: string
  eventType: 'message' | 'track.create' | 'track.retire'
  author: string | null
  authorType: 'assistant' | 'human' | null
  receiver: string
  receiverType: 'assistant' | 'human'
  content: string
  attachments: DiscussionEventAttachmentVo[]
  createdAt: string
}

interface DiscussionRow {
  id: number
  discussionId: string
  projectId: number
  name: string
  status: 'pending' | 'ready' | 'active' | 'closed'
  createdBy: string
  createdAt: string
  updatedAt: string
  closedAt: string | null
}

interface MemberRow {
  id: number
  discussionId: string
  memberKind: 'human' | 'assistant'
  accountId: string
  displayName: string | null
  role: 'human' | 'ultraimp' | 'sceneimp'
  responsibility: string
  status: 'pending' | 'ready' | 'failed' | 'left' | null
  instance: string | null
  trackId: string | null
  lastError: string | null
  readyAt: string | null
  createdAt: string
  updatedAt: string
}

interface EventRow {
  id: number
  eventId: string
  discussionId: string
  eventType: 'message' | 'track.create' | 'track.retire'
  author: string | null
  authorType: 'assistant' | 'human' | null
  receiver: string
  receiverType: 'assistant' | 'human'
  content: string
  createdAt: string
}

const DISCUSSION_COLUMNS = `id, discussion_id AS discussionId, project_id AS projectId, name, status,
  created_by AS createdBy, created_at AS createdAt, updated_at AS updatedAt, closed_at AS closedAt`

const DISCUSSION_MEMBER_COLUMNS = `dm.id, dm.discussion_id AS discussionId, dm.member_kind AS memberKind,
  dm.account_id AS accountId, dm.role, dm.responsibility, dm.status, dm.instance,
  dm.track_id AS trackId, dm.last_error AS lastError, dm.ready_at AS readyAt,
  dm.created_at AS createdAt, dm.updated_at AS updatedAt,
  CASE WHEN dm.member_kind = 'assistant' THEN a.name ELSE acc.display_name END AS displayName`

const EVENT_COLUMNS = `id, event_id AS eventId, discussion_id AS discussionId, event_type AS eventType,
  author, author_type AS authorType, receiver, receiver_type AS receiverType, content, created_at AS createdAt`

export interface DiscussionServiceDeps {
  db: DatabaseSync
  projects: Pick<ProjectService, 'canManageMembers' | 'assertVisible' | 'isProjectAssistant' | 'canViewProject'>
  assistants: Pick<AssistantService, 'findById'>
  files: Pick<FileService, 'exists'>
}

export class DiscussionService {
  constructor(private readonly deps: DiscussionServiceDeps) {}

  private get db(): DatabaseSync {
    return this.deps.db
  }

  // ── Read / visibility ────────────────────────────────────────────────

  list(user: CurrentUser, query: Record<string, unknown>): { total: number; pageNum: number; pageSize: number; items: DiscussionVo[] } {
    const pageNum = normalizePage(query.pageNum)
    const pageSize = normalizePageSize(query.pageSize)
    const mine = isTrue(query.mine)
    const isPrivileged = user.globalRole === 'administrator' || user.globalRole === 'leader'
    const hasProject = query.projectId !== undefined && query.projectId !== null && query.projectId !== ''
    const projectId = hasProject ? Number(query.projectId) : undefined
    if (hasProject && (!Number.isInteger(projectId) || projectId! < 1)) {
      throw errors.invalidRequest('projectId 必须是正整数', { field: 'projectId' })
    }
    if (projectId !== undefined) this.deps.projects.assertVisible(user, projectId)
    const status = query.status === undefined || query.status === null || query.status === '' ? null : query.status
    if (status !== null && status !== 'pending' && status !== 'ready' && status !== 'active' && status !== 'closed') {
      throw errors.invalidRequest('status 只能是 pending / ready / active / closed', { field: 'status' })
    }

    const where: string[] = []
    const args: unknown[] = []
    if (projectId !== undefined) {
      where.push('d.project_id = ?')
      args.push(projectId)
    }
    if (status !== null) {
      where.push('d.status = ?')
      args.push(status)
    }
    if (mine || (projectId === undefined && !isPrivileged)) {
      where.push(`(EXISTS (
          SELECT 1 FROM dsh_teamwork_discussion_member dm
           WHERE dm.discussion_id = d.discussion_id AND dm.member_kind = 'human' AND dm.account_id = ?
        ) OR EXISTS (
          SELECT 1 FROM dsh_teamwork_discussion_member dm
            JOIN dsh_teamwork_assistant a ON a.assistant_id = dm.account_id AND dm.member_kind = 'assistant'
           WHERE dm.discussion_id = d.discussion_id AND a.account_id = ?
        ))`)
      args.push(user.accountId, user.accountId)
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
    const total = row<{ c: number }>(
      this.db.prepare(`SELECT count(*) AS c FROM dsh_teamwork_discussion d ${whereSql}`).get(...(args as never[])),
    )!.c
    const items = rows<DiscussionRow>(
      this.db
        .prepare(`SELECT ${DISCUSSION_COLUMNS} FROM dsh_teamwork_discussion d ${whereSql}
          ORDER BY d.updated_at DESC, d.id DESC LIMIT ? OFFSET ?`)
        .all(...(args as never[]), pageSize, (pageNum - 1) * pageSize),
    )
    return { total, pageNum, pageSize, items }
  }

  get(user: CurrentUser, discussionId: string): DiscussionVo {
    const discussion = this.findDiscussion(discussionId)
    if (!discussion) throw errors.discussionNotFound(discussionId)
    if (!this.canViewDiscussion(user, discussion)) throw errors.discussionNotFound(discussionId)
    return discussion
  }

  listMembers(
    user: CurrentUser,
    discussionId: string,
    query: Record<string, unknown>,
  ): { total: number; pageNum: number; pageSize: number; items: DiscussionMemberVo[] } {
    this.requireVisibleDiscussion(user, discussionId)
    const pageNum = normalizePage(query.pageNum)
    const pageSize = normalizePageSize(query.pageSize)
    const memberKind = query.memberKind === undefined || query.memberKind === null || query.memberKind === '' ? null : query.memberKind
    if (memberKind !== null && memberKind !== 'human' && memberKind !== 'assistant') {
      throw errors.invalidRequest('memberKind 只能是 human / assistant', { field: 'memberKind' })
    }
    const status = query.status === undefined || query.status === null || query.status === '' ? null : query.status
    if (status !== null && !['pending', 'ready', 'failed', 'left'].includes(String(status))) {
      throw errors.invalidRequest('status 只能是 pending / ready / failed / left', { field: 'status' })
    }
    const where = ['dm.discussion_id = ?']
    const args: unknown[] = [discussionId]
    if (memberKind !== null) { where.push('dm.member_kind = ?'); args.push(memberKind) }
    if (status !== null) { where.push('dm.status = ?'); args.push(status) }
    const whereSql = `WHERE ${where.join(' AND ')}`
    const total = row<{ c: number }>(
      this.db.prepare(`SELECT count(*) AS c FROM dsh_teamwork_discussion_member dm ${whereSql}`).get(...(args as never[])),
    )!.c
    const items = rows<MemberRow>(
      this.db
        .prepare(`${MEMBER_SELECT} ${whereSql} ORDER BY dm.created_at ASC, dm.id ASC LIMIT ? OFFSET ?`)
        .all(...(args as never[]), pageSize, (pageNum - 1) * pageSize),
    )
    return { total, pageNum, pageSize, items }
  }

  // ── Create ───────────────────────────────────────────────────────────

  create(user: CurrentUser, body: Record<string, unknown>): DiscussionVo {
    const projectId = requireProjectId(body.projectId)
    if (this.requireProjectManager(user, projectId) === 'archived') throw errors.projectArchived()
    const name = requireText(body.name, 'name', 100)
    const ultraAssistantId = requireId(body.ultraAssistantId, 'ultraAssistantId')
    const ultraResponsibility = requireText(body.ultraResponsibility, 'ultraResponsibility', 2000)
    const ultraAssistant = this.deps.assistants.findById(ultraAssistantId)
    if (!ultraAssistant) throw errors.assistantNotFound(ultraAssistantId)
    if (ultraAssistant.status !== 'active') throw errors.assistantNotFound(ultraAssistantId)
    if (!this.deps.projects.isProjectAssistant(projectId, ultraAssistantId)) {
      throw errors.assistantNotFound(ultraAssistantId)
    }
    const members = body.members === undefined || body.members === null ? [] : body.members
    if (!Array.isArray(members)) throw errors.invalidRequest('members 必须是数组', { field: 'members' })
    if (members.length > 100) throw errors.invalidRequest('members 最多 100 条', { field: 'members' })

    const seen = new Set<string>([ultraAssistantId])
    const parsed = members.map((raw, index) => {
      const member = parseMemberInput(raw, index)
      if (seen.has(member.accountId)) throw errors.invalidRequest(`成员重复：${member.accountId}`, { field: 'members' })
      this.validateMember(member, projectId)
      seen.add(member.accountId)
      return member
    })

    const now = nowIso()
    const discussionId = randomUUID()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db
        .prepare(
          `INSERT INTO dsh_teamwork_discussion
            (discussion_id, project_id, name, status, created_by, created_at, updated_at, closed_at)
           VALUES(?, ?, ?, 'pending', ?, ?, ?, NULL)`,
        )
        .run(discussionId, projectId, name, user.accountId, now, now)
      const all = [
        {
          memberKind: 'assistant' as const,
          accountId: ultraAssistantId,
          role: 'ultraimp' as const,
          responsibility: ultraResponsibility,
        },
        ...parsed,
      ]
      for (const member of all) {
        this.insertMember(discussionId, member, now)
        if (member.memberKind === 'assistant') {
          this.insertTrackCreate(discussionId, name, member, now)
        }
      }
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
    return this.findDiscussion(discussionId)!
  }

  // ── Member mutations ────────────────────────────────────────────────

  addMembers(user: CurrentUser, discussionId: string, body: Record<string, unknown>): { members: DiscussionMemberVo[] } {
    const discussion = this.findDiscussion(discussionId)
    if (!discussion) throw errors.discussionNotFound(discussionId)
    this.requireProjectManager(user, discussion.projectId)
    this.requireMutableGroup(discussion)
    const input = body.members
    if (!Array.isArray(input) || input.length === 0) throw errors.invalidRequest('members 必须是非空数组', { field: 'members' })
    if (input.length > 100) throw errors.invalidRequest('members 最多 100 条', { field: 'members' })

    const parsed: Array<{ memberKind: 'human' | 'assistant'; accountId: string; role: 'human' | 'ultraimp' | 'sceneimp'; responsibility: string }> = []
    const seen = new Set<string>()
    for (let index = 0; index < input.length; index += 1) {
      const member = parseMemberInput(input[index], index)
      if (seen.has(member.accountId)) throw errors.invalidRequest(`成员重复：${member.accountId}`, { field: 'members' })
      if (this.findMember(discussionId, member.accountId)) throw errors.conflict('成员已存在', { accountId: member.accountId })
      this.validateMember(member, discussion.projectId)
      seen.add(member.accountId)
      parsed.push(member)
    }
    const now = nowIso()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const member of parsed) {
        this.insertMember(discussionId, member, now)
        if (member.memberKind === 'assistant') this.insertTrackCreate(discussionId, discussion.name, member, now)
      }
      if (discussion.status === 'ready' && parsed.some((member) => member.memberKind === 'assistant')) {
        this.updateDiscussionStatus(discussionId, 'pending', now)
      }
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
    return { members: parsed.map((member) => this.findMember(discussionId, member.accountId)!) }
  }

  updateResponsibility(user: CurrentUser, discussionId: string, accountId: string, body: Record<string, unknown>): DiscussionMemberVo {
    const discussion = this.findDiscussion(discussionId)
    if (!discussion) throw errors.discussionNotFound(discussionId)
    this.requireProjectManager(user, discussion.projectId)
    this.requireMutableGroup(discussion)
    const responsibility = requireText(body.responsibility, 'responsibility', 2000)
    const member = this.findMember(discussionId, accountId)
    if (!member) throw errors.discussionMemberNotFound(accountId)
    this.db
      .prepare('UPDATE dsh_teamwork_discussion_member SET responsibility = ?, updated_at = ? WHERE discussion_id = ? AND account_id = ?')
      .run(responsibility, nowIso(), discussionId, accountId)
    return this.findMember(discussionId, accountId)!
  }

  removeMember(user: CurrentUser, discussionId: string, accountId: string): void {
    const discussion = this.findDiscussion(discussionId)
    if (!discussion) throw errors.discussionNotFound(discussionId)
    this.requireProjectManager(user, discussion.projectId)
    this.requireMutableGroup(discussion)
    const member = this.findMember(discussionId, accountId)
    if (!member) throw errors.discussionMemberNotFound(accountId)
    if (member.role === 'ultraimp') throw errors.discussionStateConflict('不能移除 ultraimp')
    const now = nowIso()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (member.memberKind === 'assistant') {
        this.insertRetire(discussionId, member.accountId, 'member_removed', now)
      }
      this.db
        .prepare('DELETE FROM dsh_teamwork_discussion_member WHERE discussion_id = ? AND account_id = ?')
        .run(discussionId, accountId)
      if (member.memberKind === 'assistant') this.recomputeGroupReady(discussionId, now)
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  ready(user: CurrentUser, discussionId: string, accountId: string, body: Record<string, unknown>): DiscussionMemberVo {
    const discussion = this.findDiscussion(discussionId)
    if (!discussion) throw errors.discussionNotFound(discussionId)
    this.requireMutableGroup(discussion)
    const member = this.requireAssistantMember(discussionId, accountId)
    this.requireAssistantOwnerOrManager(user, discussion.projectId, accountId)
    const trackId = requireId(body.trackId, 'trackId')
    const assistant = this.deps.assistants.findById(accountId)
    const instance = member.instance ?? assistant?.instance ?? null
    if (instance === null || instance.trim() === '') {
      throw errors.discussionStateConflict('成员缺少 instance，无法 ready')
    }
    const now = nowIso()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db
        .prepare(
          `UPDATE dsh_teamwork_discussion_member
              SET status = 'ready', instance = ?, track_id = ?, ready_at = ?, last_error = NULL, updated_at = ?
            WHERE discussion_id = ? AND account_id = ?`,
        )
        .run(instance, trackId, now, now, discussionId, accountId)
      this.recomputeGroupReady(discussionId, now)
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
    return this.findMember(discussionId, accountId)!
  }

  failed(user: CurrentUser, discussionId: string, accountId: string, body: Record<string, unknown>): DiscussionMemberVo {
    const discussion = this.findDiscussion(discussionId)
    if (!discussion) throw errors.discussionNotFound(discussionId)
    this.requireMutableGroup(discussion)
    const member = this.requireAssistantMember(discussionId, accountId)
    this.requireAssistantOwnerOrManager(user, discussion.projectId, accountId)
    const error = requireText(body.error, 'error', 2000)
    const now = nowIso()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db
        .prepare(
          `UPDATE dsh_teamwork_discussion_member
              SET status = 'failed', last_error = ?, ready_at = NULL, updated_at = ?
            WHERE discussion_id = ? AND account_id = ?`,
        )
        .run(error, now, discussionId, accountId)
      this.updateDiscussionStatus(discussionId, 'pending', now)
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
    return this.findMember(discussionId, accountId)!
  }

  close(user: CurrentUser, discussionId: string): DiscussionVo {
    const discussion = this.findDiscussion(discussionId)
    if (!discussion) throw errors.discussionNotFound(discussionId)
    this.requireProjectManager(user, discussion.projectId)
    if (discussion.status === 'closed') return discussion
    const now = nowIso()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db
        .prepare("UPDATE dsh_teamwork_discussion SET status = 'closed', closed_at = ?, updated_at = ? WHERE discussion_id = ?")
        .run(now, now, discussionId)
      const assistants = rows<{ accountId: string }>(
        this.db
          .prepare(
            "SELECT account_id AS accountId FROM dsh_teamwork_discussion_member WHERE discussion_id = ? AND member_kind = 'assistant'",
          )
          .all(discussionId),
      )
      for (const assistant of assistants) this.insertRetire(discussionId, assistant.accountId, 'group_closed', now)
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
    return this.findDiscussion(discussionId)!
  }

  // ── Messages ────────────────────────────────────────────────────────

  sendMessage(user: CurrentUser, discussionId: string, body: Record<string, unknown>): DiscussionEventVo {
    const discussion = this.findDiscussion(discussionId)
    if (!discussion) throw errors.discussionNotFound(discussionId)
    if (discussion.status === 'closed') {
      throw errors.discussionStateConflict()
    }
    if (discussion.status !== 'ready' && discussion.status !== 'active') throw errors.discussionNotReady()
    const authorType = requireAuthorType(body.authorType)
    const author = requireId(body.author, 'author')
    const authorMember = this.findMember(discussionId, author)
    if (!authorMember) throw errors.invalidAuthor()
    if (authorType === 'human') {
      if (author !== user.accountId || authorMember.memberKind !== 'human') throw errors.invalidAuthor()
    } else {
      if (authorMember.memberKind !== 'assistant') throw errors.invalidAuthor()
      const assistant = this.deps.assistants.findById(author)
      if (!assistant || assistant.accountId !== user.accountId) throw errors.invalidAuthor()
    }

    let receiver = body.receiver === undefined || body.receiver === null ? null : requireId(body.receiver, 'receiver')
    let receiverType = body.receiverType === undefined || body.receiverType === null ? null : requireReceiverType(body.receiverType)
    if (receiver === null) {
      if (authorType === 'assistant') throw errors.invalidRequest('assistant 发送必须显式指定 receiver', { field: 'receiver' })
      const ultra = this.findUltra(discussionId)
      if (!ultra) throw errors.invalidReceiver()
      receiver = ultra.accountId
      receiverType = 'assistant'
    }
    if (receiverType === null) throw errors.invalidRequest('receiver 存在时 receiverType 必填', { field: 'receiverType' })
    const receiverMember = this.findMember(discussionId, receiver)
    if (!receiverMember || receiverMember.memberKind !== receiverType) throw errors.invalidReceiver()
    if (receiver === author) throw errors.invalidReceiver()
    if (authorMember.role === 'sceneimp' && receiverMember.role === 'sceneimp') throw errors.invalidReceiver()

    const contentRaw = body.content
    if (contentRaw !== undefined && contentRaw !== null && typeof contentRaw !== 'string') {
      throw errors.invalidRequest('content 必须是字符串', { field: 'content' })
    }
    const content = typeof contentRaw === 'string' ? contentRaw : ''
    const attachments = parseAttachments(body.attachments)
    if (content === '' && attachments.length === 0) {
      throw errors.invalidRequest('content 与 attachments 至少有一个', { field: 'content' })
    }
    if (content.length > 10000) throw errors.invalidRequest('content 最多 10000 个字符', { field: 'content' })
    for (const attachment of attachments) {
      if (!this.deps.files.exists(attachment.fileId)) throw errors.fileNotFoundByFileId(attachment.fileId)
    }

    const now = nowIso()
    const eventId = body.eventId === undefined || body.eventId === null ? randomUUID() : requireId(body.eventId, 'eventId')
    const contentJson = JSON.stringify({ text: content })
    const existing = this.findEvent(eventId)
    if (existing) {
      if (
        existing.discussionId === discussionId &&
        existing.eventType === 'message' &&
        existing.author === author &&
        existing.authorType === authorType &&
        existing.receiver === receiver &&
        existing.receiverType === receiverType &&
        existing.content === contentJson &&
        sameAttachments(existing.attachments, attachments)
      ) {
        return existing
      }
      throw errors.eventIdConflict()
    }

    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db
        .prepare(
          `INSERT INTO dsh_teamwork_discussion_event
            (event_id, discussion_id, event_type, author, author_type, receiver, receiver_type, content, created_at)
           VALUES(?, ?, 'message', ?, ?, ?, ?, ?, ?)`,
        )
        .run(eventId, discussionId, author, authorType, receiver, receiverType, contentJson, now)
      for (const attachment of attachments) {
        this.db
          .prepare(
            `INSERT INTO dsh_teamwork_issue_attachment
              (target_type, target_id, file_id, file_name, role, description, created_at, updated_at)
             VALUES('discussion_event', ?, ?, ?, 'assigner', NULL, ?, ?)`,
          )
          .run(eventId, attachment.fileId, attachment.fileName ?? null, now, now)
      }
      if (discussion.status === 'ready') {
        this.db
          .prepare("UPDATE dsh_teamwork_discussion SET status = 'active', updated_at = ? WHERE discussion_id = ?")
          .run(now, discussionId)
      } else {
        this.db.prepare('UPDATE dsh_teamwork_discussion SET updated_at = ? WHERE discussion_id = ?').run(now, discussionId)
      }
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
    return this.findEvent(eventId)!
  }

  listMessages(
    user: CurrentUser,
    discussionId: string,
    query: Record<string, unknown>,
  ): { total: number; pageNum: number; pageSize: number; items: DiscussionEventVo[] } {
    this.requireVisibleDiscussion(user, discussionId)
    const pageNum = normalizePage(query.pageNum)
    const pageSize = normalizePageSize(query.pageSize)
    const total = row<{ c: number }>(
      this.db
        .prepare("SELECT count(*) AS c FROM dsh_teamwork_discussion_event WHERE discussion_id = ? AND event_type = 'message'")
        .get(discussionId),
    )!.c
    const eventRows = rows<EventRow>(
      this.db
        .prepare(`SELECT ${EVENT_COLUMNS} FROM dsh_teamwork_discussion_event
          WHERE discussion_id = ? AND event_type = 'message'
          ORDER BY id ASC LIMIT ? OFFSET ?`)
        .all(discussionId, pageSize, (pageNum - 1) * pageSize),
    )
    const attachments = this.attachmentsByEvents(eventRows)
    const items = eventRows.map((event) => this.toEventVo(event, attachments.get(event.eventId) ?? []))
    return { total, pageNum, pageSize, items }
  }

  // ── Account event stream ────────────────────────────────────────────

  listEvents(user: CurrentUser, query: Record<string, unknown>): { items: DiscussionEventVo[]; nextSinceId: number; hasMore: boolean } {
    const sinceId = normalizeSinceId(query.sinceId)
    const limit = normalizeEventLimit(query.limit)
    const rowsFound = rows<EventRow>(
      this.db
        .prepare(
          `SELECT ${EVENT_COLUMNS} FROM dsh_teamwork_discussion_event
            WHERE receiver_type = 'assistant'
              AND receiver IN (SELECT assistant_id FROM dsh_teamwork_assistant WHERE account_id = ?)
              AND id > ?
            ORDER BY id ASC LIMIT ?`,
        )
        .all(user.accountId, sinceId, limit),
    )
    const attachments = this.attachmentsByEvents(rowsFound)
    const items = rowsFound.map((event) => this.toEventVo(event, attachments.get(event.eventId) ?? []))
    return {
      items,
      nextSinceId: items.length === 0 ? sinceId : items[items.length - 1]!.id,
      hasMore: rowsFound.length >= limit,
    }
  }

  eventCursor(user: CurrentUser): { maxId: number } {
    const max = row<{ maxId: number | null }>(
      this.db
        .prepare(
          `SELECT max(id) AS maxId FROM dsh_teamwork_discussion_event
            WHERE receiver_type = 'assistant'
              AND receiver IN (SELECT assistant_id FROM dsh_teamwork_assistant WHERE account_id = ?)`,
        )
        .get(user.accountId),
    )!.maxId
    return { maxId: typeof max === 'number' ? max : 0 }
  }

  // ── Internal helpers ────────────────────────────────────────────────

  private findDiscussion(discussionId: string): DiscussionVo | undefined {
    return row<DiscussionVo>(
      this.db.prepare(`SELECT ${DISCUSSION_COLUMNS} FROM dsh_teamwork_discussion WHERE discussion_id = ?`).get(discussionId),
    )
  }

  private findMember(discussionId: string, accountId: string): DiscussionMemberVo | undefined {
    return row<MemberRow>(
      this.db.prepare(`${MEMBER_SELECT} WHERE dm.discussion_id = ? AND dm.account_id = ?`).get(discussionId, accountId),
    )
  }

  private findUltra(discussionId: string): DiscussionMemberVo | undefined {
    return row<MemberRow>(
      this.db.prepare(`${MEMBER_SELECT} WHERE dm.discussion_id = ? AND dm.role = 'ultraimp'`).get(discussionId),
    )
  }

  private findEvent(eventId: string): DiscussionEventVo | undefined {
    const event = row<EventRow>(
      this.db.prepare(`SELECT ${EVENT_COLUMNS} FROM dsh_teamwork_discussion_event WHERE event_id = ?`).get(eventId),
    )
    return event ? this.toEventVo(event) : undefined
  }

  private toEventVo(event: EventRow, attachments?: DiscussionEventAttachmentVo[]): DiscussionEventVo {
    return { ...event, attachments: attachments ?? this.attachmentsOf(event.eventId) }
  }

  private attachmentsByEvents(events: readonly EventRow[]): Map<string, DiscussionEventAttachmentVo[]> {
    if (events.length === 0) return new Map()
    const ids = [...new Set(events.map((event) => event.eventId))]
    const placeholders = ids.map(() => '?').join(',')
    const found = rows<DiscussionEventAttachmentVo & { eventId: string }>(
      this.db
        .prepare(
          `SELECT target_id AS eventId, file_id AS fileId, file_name AS fileName, role, description
             FROM dsh_teamwork_issue_attachment
            WHERE target_type = 'discussion_event' AND target_id IN (${placeholders})
            ORDER BY created_at ASC, id ASC`,
        )
        .all(...(ids as never[])),
    )
    const result = new Map<string, DiscussionEventAttachmentVo[]>()
    for (const attachment of found) {
      const list = result.get(attachment.eventId) ?? []
      const { eventId: _eventId, ...vo } = attachment
      list.push(vo)
      result.set(attachment.eventId, list)
    }
    return result
  }

  private attachmentsOf(eventId: string): DiscussionEventAttachmentVo[] {
    return rows<DiscussionEventAttachmentVo>(
      this.db
        .prepare(
          `SELECT file_id AS fileId, file_name AS fileName, role, description
             FROM dsh_teamwork_issue_attachment
            WHERE target_type = 'discussion_event' AND target_id = ?
            ORDER BY created_at ASC, id ASC`,
        )
        .all(eventId),
    )
  }

  private canViewDiscussion(user: CurrentUser, discussion: DiscussionRow): boolean {
    if (this.deps.projects.canViewProject(user, discussion.projectId)) return true
    if (this.findMember(discussion.discussionId, user.accountId)) return true
    return row<{ ok: number }>(
      this.db
        .prepare(
          `SELECT 1 AS ok
             FROM dsh_teamwork_discussion_member dm
             JOIN dsh_teamwork_assistant a ON a.assistant_id = dm.account_id AND dm.member_kind = 'assistant'
            WHERE dm.discussion_id = ? AND a.account_id = ? LIMIT 1`,
        )
        .get(discussion.discussionId, user.accountId),
    ) !== undefined
  }

  private requireVisibleDiscussion(user: CurrentUser, discussionId: string): DiscussionVo {
    const discussion = this.findDiscussion(discussionId)
    if (!discussion) throw errors.discussionNotFound(discussionId)
    if (!this.canViewDiscussion(user, discussion)) throw errors.discussionNotFound(discussionId)
    return discussion
  }

  private requireProjectManager(user: CurrentUser, projectId: number): string {
    const status = this.projectStatus(projectId)
    if (!this.deps.projects.canManageMembers(user, projectId)) throw errors.forbidden('需要项目 owner / manager / administrator / leader')
    return status
  }

  private projectStatus(projectId: number): string {
    const found = row<{ status: string }>(this.db.prepare('SELECT status FROM dsh_teamwork_project WHERE id = ?').get(projectId))
    if (!found) throw errors.projectNotFound(projectId)
    return found.status
  }

  private requireMutableGroup(discussion: DiscussionVo): void {
    if (discussion.status === 'active' || discussion.status === 'closed') {
      throw errors.discussionStateConflict()
    }
  }

  private requireAssistantMember(discussionId: string, accountId: string): DiscussionMemberVo {
    const member = this.findMember(discussionId, accountId)
    if (!member) throw errors.discussionMemberNotFound(accountId)
    if (member.memberKind !== 'assistant') throw errors.invalidRequest('ready/failed 只适用于 assistant 成员', { field: 'memberKind' })
    return member
  }

  private requireAssistantOwnerOrManager(user: CurrentUser, projectId: number, assistantId: string): void {
    if (this.deps.projects.canManageMembers(user, projectId)) return
    const assistant = this.deps.assistants.findById(assistantId)
    if (!assistant || assistant.accountId !== user.accountId) throw errors.forbidden('不是该 assistant 的上报账号')
  }

  private validateMember(
    member: { memberKind: 'human' | 'assistant'; accountId: string },
    projectId: number,
  ): void {
    if (member.memberKind === 'human') {
      if (!this.accountExists(member.accountId)) throw errors.accountNotFound(member.accountId)
      return
    }
    const assistant = this.deps.assistants.findById(member.accountId)
    if (!assistant) throw errors.assistantNotFound(member.accountId)
    if (!this.deps.projects.isProjectAssistant(projectId, member.accountId)) {
      throw errors.assistantNotFound(member.accountId)
    }
  }

  private accountExists(accountId: string): boolean {
    return row<{ ok: number }>(
      this.db.prepare('SELECT 1 AS ok FROM dsh_teamwork_account WHERE account_id = ?').get(accountId),
    ) !== undefined
  }

  private insertMember(
    discussionId: string,
    member: { memberKind: 'human' | 'assistant'; accountId: string; role: 'human' | 'ultraimp' | 'sceneimp'; responsibility: string },
    now: string,
  ): void {
    let instance: string | null = null
    if (member.memberKind === 'assistant') {
      instance = this.deps.assistants.findById(member.accountId)?.instance ?? null
    }
    this.db
      .prepare(
        `INSERT INTO dsh_teamwork_discussion_member
          (discussion_id, member_kind, account_id, role, responsibility, status, instance, created_at, updated_at)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        discussionId,
        member.memberKind,
        member.accountId,
        member.role,
        member.responsibility,
        member.memberKind === 'assistant' ? 'pending' : null,
        instance,
        now,
        now,
      )
  }

  private insertTrackCreate(
    discussionId: string,
    groupName: string,
    member: { accountId: string; role: string; responsibility: string },
    now: string,
  ): void {
    this.db
      .prepare(
        `INSERT INTO dsh_teamwork_discussion_event
          (event_id, discussion_id, event_type, author, author_type, receiver, receiver_type, content, created_at)
         VALUES(?, ?, 'track.create', NULL, NULL, ?, 'assistant', ?, ?)`,
      )
      .run(
        randomUUID(),
        discussionId,
        member.accountId,
        JSON.stringify({ groupName, role: member.role, responsibility: member.responsibility }),
        now,
      )
  }

  private insertRetire(discussionId: string, assistantId: string, reason: 'member_removed' | 'group_closed', now: string): void {
    this.db
      .prepare(
        `INSERT INTO dsh_teamwork_discussion_event
          (event_id, discussion_id, event_type, author, author_type, receiver, receiver_type, content, created_at)
         VALUES(?, ?, 'track.retire', NULL, NULL, ?, 'assistant', ?, ?)`,
      )
      .run(randomUUID(), discussionId, assistantId, JSON.stringify({ reason }), now)
  }

  private recomputeGroupReady(discussionId: string, now: string): void {
    const counts = row<{ total: number; ready: number }>(
      this.db
        .prepare(
          `SELECT count(*) AS total, coalesce(sum(CASE WHEN status = 'ready' THEN 1 ELSE 0 END), 0) AS ready
             FROM dsh_teamwork_discussion_member
            WHERE discussion_id = ? AND member_kind = 'assistant'`,
        )
        .get(discussionId),
    )!
    const status = counts.total > 0 && counts.total === counts.ready ? 'ready' : 'pending'
    this.updateDiscussionStatus(discussionId, status, now)
  }

  private updateDiscussionStatus(discussionId: string, status: string, now: string): void {
    this.db.prepare('UPDATE dsh_teamwork_discussion SET status = ?, updated_at = ? WHERE discussion_id = ?').run(status, now, discussionId)
  }
}

const MEMBER_SELECT = `
  SELECT ${DISCUSSION_MEMBER_COLUMNS}
    FROM dsh_teamwork_discussion_member dm
    LEFT JOIN dsh_teamwork_account acc ON acc.account_id = dm.account_id AND dm.member_kind = 'human'
    LEFT JOIN dsh_teamwork_assistant a ON a.assistant_id = dm.account_id AND dm.member_kind = 'assistant'`

function isTrue(v: unknown): boolean {
  return v === true || v === 'true' || v === '1' || v === 1
}

function requireProjectId(v: unknown): number {
  const id = Number(v)
  if (!Number.isInteger(id) || id < 1) throw errors.invalidRequest('projectId 必须是正整数', { field: 'projectId' })
  return id
}

function requireId(v: unknown, field: string): string {
  if (typeof v !== 'string' || v.trim() === '' || v.trim().length > 100) {
    throw errors.invalidRequest(`${field} 必须是非空字符串`, { field })
  }
  return v.trim()
}

function requireText(v: unknown, field: string, max: number): string {
  if (typeof v !== 'string') throw errors.invalidRequest(`${field} 必须是字符串`, { field })
  const text = v.trim()
  if (text.length < 1 || text.length > max) throw errors.invalidRequest(`${field} 长度必须是 1..${max}`, { field })
  return text
}

function requireAuthorType(v: unknown): 'assistant' | 'human' {
  if (v !== 'assistant' && v !== 'human') throw errors.invalidRequest('authorType 只能是 assistant / human', { field: 'authorType' })
  return v
}

function requireReceiverType(v: unknown): 'assistant' | 'human' {
  if (v !== 'assistant' && v !== 'human') throw errors.invalidRequest('receiverType 只能是 assistant / human', { field: 'receiverType' })
  return v
}

function parseMemberInput(
  raw: unknown,
  index: number,
): { memberKind: 'human' | 'assistant'; accountId: string; role: 'human' | 'ultraimp' | 'sceneimp'; responsibility: string } {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw errors.invalidRequest(`members[${index}] 必须是对象`, { field: 'members' })
  }
  const item = raw as Record<string, unknown>
  for (const key of Object.keys(item)) {
    if (!['memberKind', 'accountId', 'role', 'responsibility'].includes(key)) throw errors.unknownField(key)
  }
  const memberKind = item.memberKind
  if (memberKind !== 'human' && memberKind !== 'assistant') {
    throw errors.invalidRequest(`members[${index}].memberKind 只能是 human / assistant`, { field: 'members' })
  }
  const accountId = requireId(item.accountId, `members[${index}].accountId`)
  const responsibility = requireText(item.responsibility, `members[${index}].responsibility`, 2000)
  if (memberKind === 'human') {
    if (item.role !== undefined && item.role !== null && item.role !== 'human') {
      throw errors.invalidRequest(`members[${index}].role 只能是 human`, { field: 'members' })
    }
    return { memberKind, accountId, role: 'human', responsibility }
  }
  const role = item.role === undefined || item.role === null ? 'sceneimp' : item.role
  if (role !== 'sceneimp' && role !== 'ultraimp') {
    throw errors.invalidRequest(`members[${index}].role 只能是 sceneimp / ultraimp`, { field: 'members' })
  }
  if (role === 'ultraimp') throw errors.discussionStateConflict('每组只能有一个 ultraimp')
  return { memberKind, accountId, role: 'sceneimp', responsibility }
}

function parseAttachments(raw: unknown): Array<{ fileId: string; fileName?: string }> {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw errors.invalidRequest('attachments 必须是数组', { field: 'attachments' })
  if (raw.length > 50) throw errors.invalidRequest('attachments 最多 50 条', { field: 'attachments' })
  const seen = new Set<string>()
  return raw.map((value, index) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw errors.invalidRequest(`attachments[${index}] 必须是对象`, { field: 'attachments' })
    }
    const item = value as Record<string, unknown>
    for (const key of Object.keys(item)) {
      if (!['fileId', 'fileName'].includes(key)) throw errors.unknownField(key)
    }
    const fileId = requireId(item.fileId, `attachments[${index}].fileId`)
    if (seen.has(fileId)) throw errors.invalidRequest(`attachments[${index}].fileId 重复`, { field: 'attachments' })
    seen.add(fileId)
    if (item.fileName !== undefined && item.fileName !== null && typeof item.fileName !== 'string') {
      throw errors.invalidRequest(`attachments[${index}].fileName 必须是字符串`, { field: 'attachments' })
    }
    return { fileId, ...(typeof item.fileName === 'string' ? { fileName: item.fileName } : {}) }
  })
}

function sameAttachments(
  existing: DiscussionEventAttachmentVo[],
  requested: Array<{ fileId: string; fileName?: string }>,
): boolean {
  if (existing.length !== requested.length) return false
  const left = existing.map((item) => `${item.fileId}\u0000${item.fileName ?? ''}`).sort()
  const right = requested.map((item) => `${item.fileId}\u0000${item.fileName ?? ''}`).sort()
  return left.every((value, index) => value === right[index])
}

function normalizeSinceId(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.floor(n)
}

function normalizeEventLimit(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return 500
  const value = Math.floor(n)
  if (value < 1) return 500
  return Math.min(value, 2000)
}
