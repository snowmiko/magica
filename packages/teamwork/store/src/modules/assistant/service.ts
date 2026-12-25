/** Ultra assistant directory: instance snapshot reporting and visibility-filtered reads. */
import type { DatabaseSync } from 'node:sqlite'
import { errors, nowIso } from '../../errors.ts'
import { row, rows } from '../../db/rows.ts'
import type { CurrentUser } from '../../current-user.ts'
import { normalizePage, normalizePageSize } from '../account/service.ts'

export interface AssistantVo {
  id: number
  assistantId: string
  accountId: string
  instance: string
  name: string
  templateId: string
  pluginName: string | null
  status: 'active' | 'inactive'
  lastSeenAt: string | null
  createdAt: string
  updatedAt: string
}

export interface AssistantReportVo {
  accountId: string
  instance: string
  reported: number
  inactivated: number
  items: AssistantVo[]
}

const ASSISTANT_COLUMNS = `id, assistant_id AS assistantId, account_id AS accountId, instance, name,
  template_id AS templateId, plugin_name AS pluginName, status, last_seen_at AS lastSeenAt,
  created_at AS createdAt, updated_at AS updatedAt`

function normalizeStatus(v: unknown): 'active' | 'inactive' | undefined {
  if (v === undefined || v === null || v === '') return undefined
  if (v === 'active' || v === 'inactive') return v
  throw errors.invalidRequest('status 只能是 active / inactive', { field: 'status' })
}

export class AssistantService {
  constructor(private readonly deps: { db: DatabaseSync }) {}

  private get db(): DatabaseSync {
    return this.deps.db
  }

  report(user: CurrentUser, body: Record<string, unknown>): AssistantReportVo {
    const instance = typeof body.instance === 'string' ? body.instance.trim() : ''
    if (instance === '' || instance.length > 100) {
      throw errors.invalidRequest('instance 必须是非空字符串（最多 100 字符）', { field: 'instance' })
    }
    if (!Array.isArray(body.assistants)) throw errors.invalidRequest('assistants 必须是数组', { field: 'assistants' })
    if (body.assistants.length > 200) throw errors.invalidRequest('assistants 最多 200 条')

    const seen = new Set<string>()
    const inputs = body.assistants.map((raw, index) => {
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
        throw errors.invalidRequest(`assistants[${index}] 必须是对象`, { field: 'assistants' })
      }
      const item = raw as Record<string, unknown>
      for (const key of Object.keys(item)) {
        if (!['assistantId', 'name', 'templateId', 'pluginName'].includes(key)) throw errors.unknownField(key)
      }
      const assistantId = typeof item.assistantId === 'string' ? item.assistantId.trim() : ''
      const name = typeof item.name === 'string' ? item.name.trim() : ''
      const templateId = typeof item.templateId === 'string' ? item.templateId.trim() : ''
      if (assistantId === '' || assistantId.length > 100) {
        throw errors.invalidRequest(`assistants[${index}].assistantId 必须非空`, { field: 'assistants' })
      }
      if (seen.has(assistantId)) throw errors.invalidRequest(`assistantId 重复：${assistantId}`)
      seen.add(assistantId)
      if (name === '' || name.length > 200) {
        throw errors.invalidRequest(`assistants[${index}].name 必须非空（最多 200 字符）`, { field: 'assistants' })
      }
      if (templateId === '' || templateId.length > 100) {
        throw errors.invalidRequest(`assistants[${index}].templateId 必须非空（最多 100 字符）`, { field: 'assistants' })
      }
      if (item.pluginName !== undefined && item.pluginName !== null && typeof item.pluginName !== 'string') {
        throw errors.invalidRequest(`assistants[${index}].pluginName 必须是字符串或 null`, { field: 'assistants' })
      }
      return {
        assistantId,
        name,
        templateId,
        pluginName: typeof item.pluginName === 'string' ? item.pluginName : null,
      }
    })

    const now = nowIso()
    const ids = inputs.map((item) => item.assistantId)
    const placeholders = ids.map(() => '?').join(',')
    this.db.exec('BEGIN IMMEDIATE')
    try {
      // Validate every existing identity before writing the snapshot.
      for (const item of inputs) {
        const existing = this.findById(item.assistantId)
        if (existing && (existing.accountId !== user.accountId || existing.instance !== instance)) {
          throw errors.assistantConflict(item.assistantId)
        }
      }

      for (const item of inputs) {
        const existing = this.findById(item.assistantId)
        if (existing) {
          this.db
            .prepare(
              `UPDATE dsh_teamwork_assistant
                  SET account_id = ?, instance = ?, name = ?, template_id = ?, plugin_name = ?,
                      status = 'active', last_seen_at = ?, updated_at = ?
                WHERE assistant_id = ?`,
            )
            .run(user.accountId, instance, item.name, item.templateId, item.pluginName, now, now, item.assistantId)
        } else {
          this.db
            .prepare(
              `INSERT INTO dsh_teamwork_assistant
                (assistant_id, account_id, instance, name, template_id, plugin_name, status, last_seen_at, created_at, updated_at)
                VALUES(?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
            )
            .run(item.assistantId, user.accountId, instance, item.name, item.templateId, item.pluginName, now, now, now)
        }
      }

      let inactivated = 0
      if (ids.length === 0) {
        const result = this.db
          .prepare(
            `UPDATE dsh_teamwork_assistant SET status = 'inactive', updated_at = ?
              WHERE account_id = ? AND instance = ? AND status = 'active'`,
          )
          .run(now, user.accountId, instance)
        inactivated = Number(result.changes)
      } else {
        const result = this.db
          .prepare(
            `UPDATE dsh_teamwork_assistant SET status = 'inactive', updated_at = ?
              WHERE account_id = ? AND instance = ? AND status = 'active'
                AND assistant_id NOT IN (${placeholders})`,
          )
          .run(now, user.accountId, instance, ...(ids as never[]))
        inactivated = Number(result.changes)
      }
      this.db.exec('COMMIT')
      return {
        accountId: user.accountId,
        instance,
        reported: inputs.length,
        inactivated,
        items: ids.map((id) => this.findById(id)!),
      }
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  list(user: CurrentUser, query: Record<string, unknown>): { total: number; pageNum: number; pageSize: number; items: AssistantVo[] } {
    const pageNum = normalizePage(query.pageNum)
    const pageSize = normalizePageSize(query.pageSize)
    const status = normalizeStatus(query.status)
    const mine = query.mine === true || query.mine === 'true' || query.mine === '1'
    const hasProject = query.projectId !== undefined && query.projectId !== null && query.projectId !== ''
    const projectId = query.projectId === undefined || query.projectId === null || query.projectId === ''
      ? undefined
      : Number(query.projectId)
    if (hasProject && (!Number.isInteger(projectId) || projectId! < 1)) {
      throw errors.invalidRequest('projectId 必须是正整数', { field: 'projectId' })
    }
    const isPrivileged = user.globalRole === 'administrator' || user.globalRole === 'leader'
    const where: string[] = []
    const args: unknown[] = []
    if (hasProject) {
      where.push(`EXISTS (SELECT 1 FROM dsh_teamwork_project_member pm
        WHERE pm.project_id = ? AND pm.account_id = a.assistant_id AND pm.member_kind = 'assistant')`)
      args.push(projectId)
    }
    if (mine || (!hasProject && !isPrivileged)) {
      where.push('a.account_id = ?')
      args.push(user.accountId)
    }
    if (status) {
      where.push('a.status = ?')
      args.push(status)
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
    const total = row<{ c: number }>(this.db.prepare(`SELECT count(*) AS c FROM dsh_teamwork_assistant a ${whereSql}`).get(...(args as never[])))!.c
    const items = rows<AssistantVo>(
      this.db
        .prepare(`SELECT ${ASSISTANT_COLUMNS} FROM dsh_teamwork_assistant a ${whereSql}
          ORDER BY a.updated_at DESC, a.id DESC LIMIT ? OFFSET ?`)
        .all(...(args as never[]), pageSize, (pageNum - 1) * pageSize),
    )
    return { total, pageNum, pageSize, items }
  }

  findById(assistantId: string): AssistantVo | undefined {
    return row<AssistantVo>(
      this.db.prepare(`SELECT ${ASSISTANT_COLUMNS} FROM dsh_teamwork_assistant WHERE assistant_id = ?`).get(assistantId),
    )
  }

}
