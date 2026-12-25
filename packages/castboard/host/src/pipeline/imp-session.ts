/**
 * Imp assistant sessions are owned by this host even when no castboard execution has
 * recorded them yet: imp binds the session to its main issue through `assigneeSessionId`,
 * and the main issue is a `source: 'im'` castboard issue with an `assigneeTaskId`.
 *
 * Resolving through the relation table lets comment delivery wake those sessions without
 * treating ordinary user sessions (which are never the assignee of an imp issue) as
 * resumable.
 *
 * @module dsh-magica-castboard/host/pipeline/imp-session
 */
import { isImSource } from '../shared/wire.ts'

export interface SessionLinkLike {
  readonly assigneeSessionId?: string
  readonly assigneeTaskId?: string
}

export interface ImpSessionLookup {
  readonly links: Readonly<Record<string, SessionLinkLike>>
  readonly issueSource: (issueId: string) => string | undefined
  /** `undefined` when the task does not exist or cannot be woken. */
  readonly taskUpdatedAt: (taskId: string) => number | undefined
}

export interface OwnedSessionTask {
  readonly taskId: string
  /**
   * Only set when the castboard task lookup missed: the imp issue still knows the exact
   * assistant session, so the wake must resume that session instead of starting a new one.
   */
  readonly resumeSessionId?: string
}

/** Castboard task owned by an imp assistant session, if the relation table binds it. */
export function impTaskIdOfSession(sessionId: string, lookup: ImpSessionLookup): string | undefined {
  if (sessionId === '') return undefined
  let best: { readonly taskId: string; readonly updatedAt: number } | undefined
  for (const [issueId, link] of Object.entries(lookup.links)) {
    if (link.assigneeSessionId !== sessionId || link.assigneeTaskId === undefined) continue
    if (!isImSource(lookup.issueSource(issueId))) continue
    const updatedAt = lookup.taskUpdatedAt(link.assigneeTaskId)
    if (updatedAt === undefined) continue
    // A session can appear on older rotated issues too; prefer the current (newest) task.
    if (best === undefined || updatedAt > best.updatedAt) best = { taskId: link.assigneeTaskId, updatedAt }
  }
  return best?.taskId
}

/**
 * Resolve the castboard task that owns this session, preferring the existing task-execution
 * lookup. The imp relation-table fallback also returns the exact session to resume when the
 * execution lookup missed.
 */
export function ownedTaskOfSession(
  sessionId: string,
  castboardTaskIdOfSession: (sessionId: string) => string | undefined,
  lookup: ImpSessionLookup,
): OwnedSessionTask | undefined {
  const castboardTaskId = castboardTaskIdOfSession(sessionId)
  if (castboardTaskId !== undefined) return { taskId: castboardTaskId }
  const impTaskId = impTaskIdOfSession(sessionId, lookup)
  return impTaskId === undefined ? undefined : { taskId: impTaskId, resumeSessionId: sessionId }
}
