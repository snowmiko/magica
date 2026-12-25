/** Data access for projects and members */
import type { DatabaseSync } from 'node:sqlite'
import { row, rows } from '../../db/rows.ts'

export type Visibility = 'public' | 'private'
export type ProjectStatus = 'active' | 'archived'
export type ProjectRole = 'owner' | 'manager' | 'member'
export type MemberKind = 'human' | 'assistant'

export interface ProjectRow {
  id: number
  name: string
  status: ProjectStatus
  visibility: Visibility
  description: string | null
  createdBy: string | null
  createdAt: string
  updatedAt: string
  owner: string | null
  memberCount: number
}

export interface MemberRow {
  id: number
  projectId: number
  memberKind: MemberKind
  accountId: string
  role: ProjectRole
  summary: string | null
  capabilities: string | null
  joinedAt: string
  updatedAt: string
  displayName: string | null
}

export interface ProjectAssistantRow {
  assistantId: string
  projectId: number
  memberKind: 'assistant'
  role: 'member'
  name: string
  instance: string
  templateId: string
  pluginName: string | null
  status: 'active' | 'inactive'
  summary: string | null
  capabilities: string | null
  joinedAt: string
  updatedAt: string
}

export interface ProjectAssistantVo extends Omit<ProjectAssistantRow, 'capabilities'> {
  capabilities: string[]
}

export interface ProjectVo {
  id: number
  name: string
  owner: string | null
  createdBy: string | null
  status: ProjectStatus
  visibility: Visibility
  description: string | null
  memberCount: number
  createdAt: string
  updatedAt: string
}

export interface MemberVo {
  id: number
  projectId: number
  memberKind: MemberKind
  accountId: string
  displayName: string | null
  role: ProjectRole
  summary: string | null
  capabilities: string[]
  joinedAt: string
  updatedAt: string
}

export interface ProjectDetailVo extends ProjectVo {
  members: MemberVo[]
}

export function toProjectVo(p: ProjectRow): ProjectVo {
  return {
    id: p.id, name: p.name, owner: p.owner, createdBy: p.createdBy, status: p.status,
    visibility: p.visibility, description: p.description, memberCount: p.memberCount,
    createdAt: p.createdAt, updatedAt: p.updatedAt,
  }
}

export function parseCapabilities(raw: string | null): string[] {
  if (raw === null || raw.trim() === '') return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : []
  } catch {
    return []
  }
}

export function toMemberVo(m: MemberRow): MemberVo {
  return {
    id: m.id, projectId: m.projectId, memberKind: m.memberKind, accountId: m.accountId,
    displayName: m.displayName ?? m.accountId, role: m.role, summary: m.summary,
    capabilities: parseCapabilities(m.capabilities),
    joinedAt: m.joinedAt, updatedAt: m.updatedAt,
  }
}

export function toProjectAssistantVo(m: ProjectAssistantRow): ProjectAssistantVo {
  return {
    ...m,
    memberKind: 'assistant',
    role: 'member',
    capabilities: parseCapabilities(m.capabilities),
  }
}

const PROJECT_SELECT = `
  SELECT p.id, p.name, p.status, p.visibility, p.description,
         p.created_by AS createdBy, p.created_at AS createdAt, p.updated_at AS updatedAt,
         (SELECT m2.account_id FROM dsh_teamwork_project_member m2
           WHERE m2.project_id = p.id AND m2.member_kind = 'human' AND m2.role = 'owner'
           ORDER BY m2.joined_at ASC, m2.id ASC LIMIT 1) AS owner,
         (SELECT count(*) FROM dsh_teamwork_project_member m3 WHERE m3.project_id = p.id) AS memberCount
    FROM dsh_teamwork_project p`

const MEMBER_SELECT = `
  SELECT m.id, m.project_id AS projectId, m.member_kind AS memberKind,
         m.account_id AS accountId, m.role, m.summary, m.capabilities,
         m.joined_at AS joinedAt, m.updated_at AS updatedAt,
         CASE WHEN m.member_kind = 'assistant' THEN s.name ELSE a.display_name END AS displayName
    FROM dsh_teamwork_project_member m
    LEFT JOIN dsh_teamwork_account a ON a.account_id = m.account_id AND m.member_kind = 'human'
    LEFT JOIN dsh_teamwork_assistant s ON s.assistant_id = m.account_id AND m.member_kind = 'assistant'`

export class ProjectMapper {
  constructor(private readonly db: DatabaseSync) {}

  list(opts: {
    accountId: string | null
    keyword: string | null
    includeArchived: boolean
    pageNum: number
    pageSize: number
    sort: 'updated' | 'name'
  }): {
    total: number
    items: ProjectVo[]
  } {
    const where: string[] = []
    const args: unknown[] = []
    if (opts.accountId !== null) {
      where.push("pm.account_id = ? AND pm.member_kind = 'human'")
      args.push(opts.accountId)
    }
    if (!opts.includeArchived) where.push("p.status = 'active'")
    if (opts.keyword) {
      where.push('p.name LIKE ?')
      args.push('%' + opts.keyword + '%')
    }
    const join = opts.accountId !== null
      ? "JOIN dsh_teamwork_project_member pm ON pm.project_id = p.id AND pm.member_kind = 'human'"
      : ''
    const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : ''
    const orderBy = opts.sort === 'name'
      ? 'ORDER BY p.name COLLATE NOCASE ASC, p.id DESC'
      : 'ORDER BY p.updated_at DESC, p.id DESC'

    const total = row<{ c: number }>(
      this.db.prepare('SELECT count(*) AS c FROM dsh_teamwork_project p ' + join + ' ' + whereSql).get(...(args as never[])),
    )!.c
    const items = rows<ProjectRow>(
      this.db
        .prepare(PROJECT_SELECT + ' ' + join + ' ' + whereSql + ' ' + orderBy + ' LIMIT ? OFFSET ?')
        .all(...(args as never[]), opts.pageSize, (opts.pageNum - 1) * opts.pageSize),
    ).map(toProjectVo)
    return { total, items }
  }

  mine(accountId: string, includeArchived: boolean): ProjectVo[] {
    const active = includeArchived ? '' : "AND p.status = 'active'"
    return rows<ProjectRow>(
      this.db
        .prepare(
          PROJECT_SELECT +
            " JOIN dsh_teamwork_project_member pm ON pm.project_id = p.id AND pm.member_kind = 'human' WHERE pm.account_id = ? " +
            active +
            ' ORDER BY p.updated_at DESC, p.id DESC',
        )
        .all(accountId),
    ).map(toProjectVo)
  }

  findById(id: number): ProjectRow | undefined {
    return row<ProjectRow>(this.db.prepare(PROJECT_SELECT + ' WHERE p.id = ?').get(id))
  }

  findByName(name: string): { id: number } | undefined {
    return row<{ id: number }>(this.db.prepare('SELECT id FROM dsh_teamwork_project WHERE name = ?').get(name))
  }

  insert(input: { name: string; visibility: Visibility; description: string | null; createdBy: string; now: string }): number {
    return row<{ id: number }>(
      this.db
        .prepare(
          `INSERT INTO dsh_teamwork_project(name, status, visibility, description, created_by, created_at, updated_at)
           VALUES(?, 'active', ?, ?, ?, ?, ?) RETURNING id`,
        )
        .get(input.name, input.visibility, input.description, input.createdBy, input.now, input.now),
    )!.id
  }

  update(id: number, patch: { name?: string; description?: string | null; visibility?: Visibility; status?: ProjectStatus }, now: string): void {
    const sets: string[] = []
    const args: unknown[] = []
    if (patch.name !== undefined) { sets.push('name = ?'); args.push(patch.name) }
    if (patch.description !== undefined) { sets.push('description = ?'); args.push(patch.description) }
    if (patch.visibility !== undefined) { sets.push('visibility = ?'); args.push(patch.visibility) }
    if (patch.status !== undefined) { sets.push('status = ?'); args.push(patch.status) }
    if (!sets.length) return
    sets.push('updated_at = ?')
    args.push(now, id)
    this.db.prepare('UPDATE dsh_teamwork_project SET ' + sets.join(', ') + ' WHERE id = ?').run(...(args as never[]))
  }

  remove(id: number): void {
    this.db.prepare('DELETE FROM dsh_teamwork_project WHERE id = ?').run(id)
  }

  memberCount(projectId: number): number {
    return row<{ c: number }>(this.db.prepare('SELECT count(*) AS c FROM dsh_teamwork_project_member WHERE project_id = ?').get(projectId))!.c
  }

  members(projectId: number): MemberRow[] {
    return rows<MemberRow>(this.db.prepare(MEMBER_SELECT + ' WHERE m.project_id = ? ORDER BY m.joined_at ASC, m.id ASC').all(projectId))
  }

  membersPage(
    projectId: number,
    opts: { pageNum: number; pageSize: number; memberKind?: MemberKind },
  ): { total: number; items: MemberRow[] } {
    const where = ['m.project_id = ?']
    const args: unknown[] = [projectId]
    if (opts.memberKind) {
      where.push('m.member_kind = ?')
      args.push(opts.memberKind)
    }
    const whereSql = `WHERE ${where.join(' AND ')}`
    const total = row<{ c: number }>(
      this.db.prepare(`SELECT count(*) AS c FROM dsh_teamwork_project_member m ${whereSql}`).get(...(args as never[])),
    )!.c
    const items = rows<MemberRow>(
      this.db
        .prepare(`${MEMBER_SELECT} ${whereSql} ORDER BY m.joined_at ASC, m.id ASC LIMIT ? OFFSET ?`)
        .all(...(args as never[]), opts.pageSize, (opts.pageNum - 1) * opts.pageSize),
    )
    return { total, items }
  }

  findMember(projectId: number, accountId: string): MemberRow | undefined {
    return row<MemberRow>(this.db.prepare(MEMBER_SELECT + ' WHERE m.project_id = ? AND m.account_id = ?').get(projectId, accountId))
  }

  findHumanMember(projectId: number, accountId: string): MemberRow | undefined {
    return row<MemberRow>(
      this.db.prepare(MEMBER_SELECT + " WHERE m.project_id = ? AND m.account_id = ? AND m.member_kind = 'human'").get(projectId, accountId),
    )
  }

  upsertMember(
    projectId: number,
    accountId: string,
    role: ProjectRole,
    now: string,
    opts: { memberKind?: MemberKind; summary?: string | null; capabilities?: string[] } = {},
  ): void {
    const memberKind = opts.memberKind ?? 'human'
    const capabilities = opts.capabilities === undefined ? undefined : JSON.stringify(opts.capabilities)
    const existing = this.findMember(projectId, accountId)
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO dsh_teamwork_project_member
            (project_id, member_kind, account_id, role, summary, capabilities, joined_at, updated_at)
           VALUES(?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(projectId, memberKind, accountId, role, opts.summary ?? null, capabilities ?? null, now, now)
      return
    }
    const sets = ['role = ?', 'updated_at = ?']
    const args: unknown[] = [role, now]
    if (opts.summary !== undefined) { sets.push('summary = ?'); args.push(opts.summary) }
    if (capabilities !== undefined) { sets.push('capabilities = ?'); args.push(capabilities) }
    args.push(projectId, accountId)
    this.db.prepare(`UPDATE dsh_teamwork_project_member SET ${sets.join(', ')} WHERE project_id = ? AND account_id = ?`).run(...(args as never[]))
  }

  projectAssistantsPage(
    projectId: number,
    opts: { pageNum: number; pageSize: number },
  ): { total: number; items: ProjectAssistantRow[] } {
    const total = row<{ c: number }>(
      this.db
        .prepare(
          "SELECT count(*) AS c FROM dsh_teamwork_project_member pm WHERE pm.project_id = ? AND pm.member_kind = 'assistant'",
        )
        .get(projectId),
    )!.c
    const items = rows<ProjectAssistantRow>(
      this.db
        .prepare(
          `SELECT pm.account_id AS assistantId, pm.project_id AS projectId, 'assistant' AS memberKind,
                  'member' AS role, a.name, a.instance, a.template_id AS templateId, a.plugin_name AS pluginName,
                  a.status, pm.summary, pm.capabilities, pm.joined_at AS joinedAt, pm.updated_at AS updatedAt
             FROM dsh_teamwork_project_member pm
             JOIN dsh_teamwork_assistant a ON a.assistant_id = pm.account_id
            WHERE pm.project_id = ? AND pm.member_kind = 'assistant'
            ORDER BY pm.joined_at ASC, pm.id ASC
            LIMIT ? OFFSET ?`,
        )
        .all(projectId, opts.pageSize, (opts.pageNum - 1) * opts.pageSize),
    )
    return { total, items }
  }

  findProjectAssistant(projectId: number, assistantId: string): ProjectAssistantRow | undefined {
    return row<ProjectAssistantRow>(
      this.db
        .prepare(
          `SELECT pm.account_id AS assistantId, pm.project_id AS projectId, 'assistant' AS memberKind,
                  'member' AS role, a.name, a.instance, a.template_id AS templateId, a.plugin_name AS pluginName,
                  a.status, pm.summary, pm.capabilities, pm.joined_at AS joinedAt, pm.updated_at AS updatedAt
             FROM dsh_teamwork_project_member pm
             JOIN dsh_teamwork_assistant a ON a.assistant_id = pm.account_id
            WHERE pm.project_id = ? AND pm.account_id = ? AND pm.member_kind = 'assistant'`,
        )
        .get(projectId, assistantId),
    )
  }

  isProjectAssistant(projectId: number, assistantId: string): boolean {
    return row<{ ok: number }>(
      this.db
        .prepare(
          "SELECT 1 AS ok FROM dsh_teamwork_project_member WHERE project_id = ? AND account_id = ? AND member_kind = 'assistant'",
        )
        .get(projectId, assistantId),
    ) !== undefined
  }

  hasOpenDiscussionForAssistant(projectId: number, assistantId: string): string | null {
    const found = row<{ discussionId: string }>(
      this.db
        .prepare(
          `SELECT d.discussion_id AS discussionId
             FROM dsh_teamwork_discussion d
             JOIN dsh_teamwork_discussion_member dm ON dm.discussion_id = d.discussion_id
            WHERE d.project_id = ? AND dm.account_id = ? AND dm.member_kind = 'assistant'
              AND d.status IN ('pending','ready','active')
            LIMIT 1`,
        )
        .get(projectId, assistantId),
    )
    return found?.discussionId ?? null
  }

  discussionCount(projectId: number): number {
    return row<{ c: number }>(
      this.db.prepare('SELECT count(*) AS c FROM dsh_teamwork_discussion WHERE project_id = ?').get(projectId),
    )!.c
  }

  removeMember(projectId: number, accountId: string): void {
    this.db.prepare('DELETE FROM dsh_teamwork_project_member WHERE project_id = ? AND account_id = ?').run(projectId, accountId)
  }

  transferOwner(projectId: number, nextAccountId: string, now: string): void {
    this.db
      .prepare("UPDATE dsh_teamwork_project_member SET role = 'manager', updated_at = ? WHERE project_id = ? AND role = 'owner' AND account_id <> ?")
      .run(now, projectId, nextAccountId)
    this.db
      .prepare(
        `INSERT INTO dsh_teamwork_project_member(project_id, account_id, role, joined_at, updated_at)
         VALUES(?, ?, 'owner', ?, ?)
         ON CONFLICT(project_id, account_id) DO UPDATE SET role = 'owner', updated_at = excluded.updated_at`,
      )
      .run(projectId, nextAccountId, now, now)
  }

  issueCount(projectId: number): number {
    return row<{ c: number }>(this.db.prepare('SELECT count(*) AS c FROM dsh_teamwork_issue WHERE project_id = ?').get(projectId))!.c
  }

  publicProjectsOwnedBy(accountId: string): string[] {
    return rows<{ name: string }>(
      this.db
        .prepare(
          `SELECT p.name FROM dsh_teamwork_project p
             JOIN dsh_teamwork_project_member m ON m.project_id = p.id
            WHERE m.account_id = ? AND m.role = 'owner' AND p.visibility = 'public'`,
        )
        .all(accountId),
    ).map((r) => r.name)
  }

}
