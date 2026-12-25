/**
 * Request parsing, routing lookups and the dispatched-issues projection for `/issues`.
 *
 * @module dsh-magica-castboard/host/http/routes/issue-helpers
 */
import { eventLog } from '../../shared/event-log.ts'
import { mapLimit } from '../../shared/async.ts'
import { HttpFailure, type RouteContext } from '../router.ts'
import { isValidIssueId } from '../../ledger/issue-validate.ts'
import type { ThreadComment } from '../../model.ts'
import type { IssueRouteDeps } from './issue-contract.ts'

const MAX_DISPATCHED = 50

const BRIEF_CONCURRENCY = 4

export function warn(event: string, detail: string): void {
  eventLog('warn', event, detail)
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function issueIdOf(context: RouteContext): string {
  const id = context.params.id ?? ''
  if (!isValidIssueId(id)) throw new HttpFailure('invalid_input', '无效的 issue id', 400)
  return id
}

export function stringField(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new HttpFailure('invalid_input', `${key} 必须是字符串`, 400)
  return value
}

export function requiredText(body: Record<string, unknown>, key: string): string {
  const value = stringField(body, key)?.trim() ?? ''
  if (value === '') throw new HttpFailure('invalid_input', `${key} 必填`, 400)
  return value
}

export function trimmedField(body: Record<string, unknown>, key: string): string | undefined {
  const value = stringField(body, key)?.trim()
  return value === undefined || value === '' ? undefined : value
}

export function attachmentsField(body: Record<string, unknown>): string[] | undefined {
  const value = body.attachments
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) throw new HttpFailure('invalid_input', 'attachments 必须是字符串数组', 400)
  const paths: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const path = item.trim()
    if (path !== '' && !paths.includes(path)) paths.push(path)
  }
  return paths.length === 0 ? undefined : paths
}

export function taskAlive(deps: IssueRouteDeps, taskId: string | undefined): boolean {
  if (taskId === undefined || taskId === '') return false
  if (deps.taskExists !== undefined) return deps.taskExists(taskId)
  return deps.tasks.get(taskId) !== undefined
}

/**
 * An issue converted to a task whose card no longer exists. It cannot pass the store's
 * abandon gate (status is `routing`), so it would otherwise stay pending forever.
 */
export function isDanglingRouting(deps: IssueRouteDeps, issueId: string): boolean {
  const summary = deps.issues.summary(issueId)
  if (summary === undefined || summary.status !== 'routing') return false
  return !taskAlive(deps, summary.assigneeTask)
}

export async function abandonRemoteIfNeeded(deps: IssueRouteDeps, issueId: string): Promise<void> {
  const record = await deps.issues.get(issueId)
  if (record === undefined) return
  const remote = deps.abandonRemote
  if (remote === undefined) throw new HttpFailure('internal', '共享库不可用：不能放弃 issue', 503)
  await remote([issueId])
}

export async function commentsOf(deps: IssueRouteDeps, issueId: string): Promise<ThreadComment[]> {
  try {
    return await deps.thread.list(issueId)
  } catch (error) {
    warn('issue-comments-read-failed', `${issueId}: ${errorText(error)}`)
    return []
  }
}

export async function listDispatched(deps: IssueRouteDeps): Promise<{
  issues: Array<Record<string, unknown>>
  truncated: boolean
}> {
  await deps.links.load()
  const recency = (issueId: string): number => {
    const link = deps.links.get(issueId)
    return Math.max(link?.lastCommentAt ?? 0, link?.lastSeenAt ?? 0)
  }
  const mine = deps.links
    .issueIds()
    .filter(issueId => deps.links.get(issueId)?.assignerSessionId !== undefined)
    .sort((left, right) => recency(right) - recency(left))
  const capped = mine.slice(0, MAX_DISPATCHED)

  const rows = await mapLimit(capped, BRIEF_CONCURRENCY, async (issueId) => {
    const link = deps.links.get(issueId)
    const lastCommentAt = link?.lastCommentAt
    const base: Record<string, unknown> = {
      issueId,
      hasUnread: lastCommentAt !== undefined && lastCommentAt > (link?.lastSeenAt ?? 0),
      ...(lastCommentAt === undefined ? {} : { lastCommentAt }),
      ...(link?.assigneeTaskId === undefined ? {} : { assigneeTaskId: link.assigneeTaskId }),
    }
    if (deps.issueBrief === undefined) return base
    try {
      const brief = await deps.issueBrief(issueId)
      if (brief === undefined) return base
      return {
        ...base,
        ...(brief.title === undefined ? {} : { title: brief.title }),
        ...(brief.status === undefined ? {} : { status: brief.status }),
        ...(brief.urgency === undefined ? {} : { urgency: brief.urgency }),
        ...(brief.assignee === undefined ? {} : { assignee: brief.assignee }),
      }
    } catch {
      // Offline or the issue was erased: return the id and unread state without failing the batch.
      return base
    }
  })
  return { issues: rows, truncated: mine.length > capped.length }
}
