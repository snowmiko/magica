/**
 * Request payload parsing and task-record mutation helpers for the `/tasks` route group.
 *
 * @module dsh-magica-castboard/host/http/routes/task-payload
 */
import { normalizeInlineAcceptanceStrategies, type AcceptanceStrategy } from '../../exec/acceptance.ts'
import { withNextRunAt } from '../../dispatch/cron.ts'
import { summarize } from '../../ledger/task-derive.ts'
import { eventLog } from '../../shared/event-log.ts'
import {
  type ChecklistDraftItem,
  type ChecklistItem,
  type ExecutionConfig,
  type IssueSummary,
  type PermissionMode,
  type TaskDetailResponse,
  type TaskModel,
  type TaskRecord,
  type TaskStatus,
  type TaskSummary,
  type UpdateTaskBody,
} from '../../model.ts'
import {
  asPermission,
  asUrgency,
  checklistFromTexts,
  normalizeAcceptanceStrategyIds,
  normalizeChecklist,
  normalizeExecution,
  normalizeModel,
  normalizeTitle,
} from '../../rules.ts'
import {
  fail,
  invalidInput,
  objectBody,
  optionalString,
  requireString,
  str,
  unavailable,
  type RouteDeps,
} from './shared.ts'
import type { IssueRouteCapabilities } from './issues.ts'

export type TaskRoutesDeps = RouteDeps & Pick<IssueRouteCapabilities, 'workspaces'>

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

type ArchiveFace = { archiveSessions?: (sessionId: string) => Promise<void> }

export function optionalBody(context: Parameters<typeof objectBody>[0]): Record<string, unknown> {
  return context.body === undefined || context.body === null ? {} : objectBody(context)
}

export function optionalBoolean(body: Record<string, unknown>, key: string): boolean | undefined {
  const value = body[key]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'boolean') throw fail('invalid_input', `${key} 必须是布尔`, 400)
  return value
}

// Without a registry, skip the existence check and accept the workspace.
export function lookupWorkspace(
  deps: TaskRoutesDeps,
  workspaceId: string,
): { exists: boolean; path?: string } {
  const registry = deps.workspaces
  if (registry === undefined) return { exists: true }
  const raw = registry.get(workspaceId)
  if (raw === undefined || raw === null) return { exists: false }
  const path = (raw as { path?: unknown }).path
  return {
    exists: true,
    ...(typeof path === 'string' && path.trim() !== '' ? { path: path.trim() } : {}),
  }
}

export function readExecution(raw: unknown): ExecutionConfig {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw fail('invalid_input', 'execution 必须是 { mode, cron } 对象', 400)
  }
  const record = raw as { mode?: unknown; cron?: unknown }
  if (record.mode !== undefined && typeof record.mode !== 'string') {
    throw fail('invalid_input', 'execution.mode 必须是字符串', 400)
  }
  if (record.cron !== undefined && typeof record.cron !== 'string') {
    throw fail('invalid_input', 'execution.cron 必须是字符串', 400)
  }
  try {
    return normalizeExecution({
      ...(record.mode === undefined ? {} : { mode: record.mode }),
      ...(record.cron === undefined ? {} : { cron: record.cron }),
    })
  } catch (error) {
    throw invalidInput(error)
  }
}

export function readChecklist(raw: unknown): ChecklistItem[] | undefined {
  if (raw === undefined || raw === null) return undefined
  if (!Array.isArray(raw)) throw fail('invalid_input', 'checklist 必须是字符串数组', 400)
  const texts: string[] = []
  for (const entry of raw) {
    if (typeof entry !== 'string') throw fail('invalid_input', 'checklist 必须是字符串数组', 400)
    texts.push(entry)
  }
  try {
    const items = checklistFromTexts(texts)
    return items.length === 0 ? undefined : items
  } catch (error) {
    throw invalidInput(error)
  }
}

// Reject unknown spellings instead of silently falling back to the default.
export function readPermission(raw: unknown, fallback: PermissionMode): PermissionMode {
  if (raw === undefined || raw === null) return fallback
  if (typeof raw !== 'string') throw fail('invalid_input', 'permission 必须是字符串', 400)
  try {
    return asPermission(raw)
  } catch (error) {
    throw invalidInput(error)
  }
}

export function readModel(raw: unknown): TaskModel {
  try {
    return normalizeModel(raw)
  } catch (error) {
    throw invalidInput(error)
  }
}

export function readStrategyIds(raw: unknown): string[] | undefined {
  return normalizeAcceptanceStrategyIds(raw)
}

export function readInlineStrategies(raw: unknown): AcceptanceStrategy[] | undefined {
  return normalizeInlineAcceptanceStrategies(raw)
}

export function trimmed(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const text = value.trim()
  return text === '' ? undefined : text
}

export function summaryOf(deps: RouteDeps, task: TaskRecord): TaskSummary {
  return withNextRunAt(summarize(task), deps.now())
}

export function archiveFaceOf(deps: TaskRoutesDeps): ((sessionId: string) => Promise<void>) | undefined {
  const face = deps.execution as unknown as ArchiveFace
  const archive = face.archiveSessions
  return typeof archive === 'function' ? id => archive.call(deps.execution, id) : undefined
}

/**
 * Leaving review clears the injected marker; moving back to todo marks the round as
 * failed; entering review again or being taken over starts a clean round.
 */
export function applyAcceptanceBookkeeping(task: TaskRecord, to: TaskStatus, nowMs: number): void {
  const hadInjection = task.acceptanceInjectedAt !== undefined
  if (to !== 'in_review') delete task.acceptanceInjectedAt
  if (to === 'todo' && hadInjection) task.acceptanceFailedAt = nowMs
  if (to === 'in_progress' || to === 'in_review') delete task.acceptanceFailedAt
}

export function applyTaskUpdate(deps: TaskRoutesDeps, task: TaskRecord, body: UpdateTaskBody & Record<string, unknown>, nowMs: number): void {
  if ('title' in body) task.title = normalizeTitle(requireString(body, 'title', 200))
  if ('detail' in body) {
    const value = body.detail
    if (value === null) task.detail = ''
    else if (typeof value !== 'string') throw fail('invalid_input', 'detail 必须是字符串', 400)
    else task.detail = value
  }
  if ('urgency' in body) {
    task.urgency = asUrgency(requireString(body, 'urgency', 20))
  }
  if ('blocked' in body) {
    const value = body.blocked
    if (typeof value !== 'boolean') throw fail('invalid_input', 'blocked 必须是布尔', 400)
    task.blocked = value
  }
  if ('workspaceId' in body) {
    const workspaceId = trimmed(str(body, 'workspaceId') ?? undefined)
    if (workspaceId === undefined) throw fail('invalid_input', 'workspaceId 必填', 400)
    const workspace = lookupWorkspace(deps, workspaceId)
    if (!workspace.exists) throw fail('not_found', '未知的项目', 404)
    task.workspaceId = workspaceId
    // Reassigning a workspace must also update cwd; the path identifies the workspace across instances.
    if (workspace.path !== undefined) task.cwd = workspace.path
  }
  if ('execution' in body && body.execution !== undefined && body.execution !== null) {
    task.execution = readExecution(body.execution)
  }
  if ('model' in body) {
    if (body.model === null) delete task.model
    else if (body.model === undefined) { /* keep the current value */ }
    else task.model = readModel(body.model)
  }
  if ('presetId' in body) {
    if (body.presetId === null) delete task.presetId
    else if (body.presetId !== undefined) {
      const presetId = trimmed(str(body, 'presetId') ?? undefined)
      if (presetId === undefined) throw fail('invalid_input', 'presetId 不能为空串', 400)
      task.presetId = presetId
    }
  }
  if ('agent' in body) {
    if (body.agent === null) delete task.agent
    else if (body.agent !== undefined) {
      const agent = trimmed(str(body, 'agent') ?? undefined)
      if (agent === undefined) throw fail('invalid_input', 'agent 不能为空串', 400)
      task.agent = agent
    }
  }
  if ('permission' in body) {
    if (body.permission === null) delete task.permission
    else if (body.permission !== undefined) {
      if (typeof body.permission !== 'string') throw fail('invalid_input', 'permission 必须是字符串', 400)
      try {
        task.permission = asPermission(body.permission)
      } catch (error) {
        throw invalidInput(error)
      }
    }
  }
  if ('checklist' in body) {
    if (body.checklist === null) delete task.checklist
    else if (body.checklist !== undefined) {
      try {
        const items = normalizeChecklist(body.checklist)
        if (items.length === 0) delete task.checklist
        else task.checklist = items
      } catch (error) {
        throw invalidInput(error)
      }
    }
  }
  if ('acceptanceStrategyIds' in body) {
    if (body.acceptanceStrategyIds === null) delete task.acceptanceStrategyIds
    else if (body.acceptanceStrategyIds !== undefined) {
      const ids = readStrategyIds(body.acceptanceStrategyIds)
      if (ids === undefined) delete task.acceptanceStrategyIds
      else task.acceptanceStrategyIds = ids
    }
  }
  if ('acceptanceStrategies' in body) {
    if (body.acceptanceStrategies === null) {
      delete task.acceptanceStrategies
    } else if (body.acceptanceStrategies !== undefined) {
      const inline = readInlineStrategies(body.acceptanceStrategies)
      if (inline === undefined) {
        delete task.acceptanceStrategies
        delete task.acceptanceStrategyIds
      } else {
        task.acceptanceStrategies = inline
        // The two shapes are exclusive: an inline list clears the id references.
        delete task.acceptanceStrategyIds
      }
    }
  }
  task.updatedAt = nowMs
  task.updatedBy = { kind: 'user' }
}

export function applyChecklistUpdate(task: TaskRecord, body: Record<string, unknown>, nowMs: number): ChecklistItem[] {
  if (Array.isArray(body.items)) {
    try {
      const items = normalizeChecklist(body.items as ChecklistDraftItem[])
      // In a whole-list submit, an item checked without a checker was checked by the user.
      return items.map(item => item.checked && item.checkedBy === undefined
        ? { ...item, checkedBy: 'user', checkedAt: nowMs }
        : item)
    } catch (error) {
      throw invalidInput(error)
    }
  }
  const checked = optionalBoolean(body, 'checked')
  if (checked === undefined) throw fail('invalid_input', '缺少 items 或 checked', 400)
  const items = [...(task.checklist ?? [])]
  let index = -1
  const itemId = trimmed(str(body, 'itemId') ?? undefined) ?? trimmed(str(body, 'id') ?? undefined)
  if (itemId !== undefined) index = items.findIndex(item => item.id === itemId)
  else {
    const rawIndex = body.index
    if (typeof rawIndex === 'number' && Number.isInteger(rawIndex)) index = rawIndex
  }
  const item = index >= 0 ? items[index] : undefined
  if (item === undefined) throw fail('invalid_input', '清单条目不存在', 404)
  if (checked) {
    const note = trimmed(optionalString(body, 'note', 400))
    item.checked = true
    item.checkedBy = 'user'
    item.checkedAt = nowMs
    if (note === undefined) delete item.note
    else item.note = note
  } else {
    item.checked = false
    delete item.checkedBy
    delete item.checkedAt
    delete item.note
  }
  return items
}

// After a card is purged, release its source issue instead of leaving it in routing.
export async function detachSourceIssue(deps: TaskRoutesDeps, task: TaskRecord): Promise<void> {
  const issueId = task.issueId
  if (issueId === undefined || issueId === '') return
  try {
    const issue = await deps.issues.get(issueId)
    // Only records still in `routing` need releasing: the card is gone, so it can never
    // receive an `assigneeTask`. Records with a final outcome are history.
    if (issue !== undefined && issue.assigneeTask === task.id && issue.status === 'routing') {
      await deps.issues.update(issueId, (draft) => {
        if (draft.assigneeTask !== task.id) return false
        draft.status = 'abandoned'
      }, 'issue-abandoned')
    }
    await deps.links.remove(issueId)
  } catch (error) {
    eventLog('warn', 'purge-issue-cleanup-failed', `${issueId}: ${errorText(error)}`)
  }
}

export function derivedIssuesOf(deps: TaskRoutesDeps, task: TaskRecord): NonNullable<TaskDetailResponse['issues']> {
  const ids = task.derivedIssues ?? []
  return ids.map((id) => {
    const summary: IssueSummary | undefined = deps.issues.summary(id)
    return summary === undefined
      ? { id }
      : {
          id: summary.id,
          title: summary.title,
          status: summary.status,
          urgency: summary.urgency,
          createdAt: summary.createdAt,
        }
  })
}

export async function strategiesOf(deps: TaskRoutesDeps, task: TaskRecord): Promise<AcceptanceStrategy[]> {
  const inline = task.acceptanceStrategies ?? []
  const ids = task.acceptanceStrategyIds ?? []
  if (ids.length === 0) return [...inline]
  let catalog: readonly AcceptanceStrategy[] = []
  try {
    catalog = await deps.acceptanceStrategies.list()
  } catch (error) {
    eventLog('warn', 'acceptance-strategies-unreadable', errorText(error))
  }
  const resolved = ids
    .map(id => catalog.find(strategy => strategy.id === id))
    .filter((strategy): strategy is AcceptanceStrategy => strategy !== undefined)
  return [...resolved, ...inline]
}

export function runFailure(_taskId: string, error: string): never {
  if (error.startsWith('no task') || error.startsWith('unknown workspace')) {
    throw fail('not_found', error, 404)
  }
  if (error.includes('abandoned')) throw fail('invalid_transition', error, 400)
  if (error.includes('no session facade') || error.includes('execution service is disposed')) {
    throw unavailable(`执行服务不可用：${error}`)
  }
  throw fail('conflict', `执行未启动：${error}`, 409)
}
