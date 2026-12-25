/**
 * Pure issue-record conversions and merge predicates used by the issue store.
 *
 * @module dsh-magica-castboard/host/ledger/issue-codec
 */
import {
  PLANNING_ISSUE_STATUSES,
  MERGEABLE_ISSUE_STATUSES,
  type IssueDraft,
  type IssueMeta,
  type IssueRecord,
  type IssueStatus,
  type RemoteIssueDraft,
} from '../model.ts'
import { newIssueId, projectMeta } from './issue-validate.ts'

export function isPlanning(status: IssueStatus): boolean {
  return (PLANNING_ISSUE_STATUSES as readonly string[]).includes(status)
}

export function isMergeable(status: IssueStatus): boolean {
  return (MERGEABLE_ISSUE_STATUSES as readonly string[]).includes(status)
}

export function freezeDeep<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  for (const item of Object.values(value as Record<string, unknown>)) freezeDeep(item)
  return Object.freeze(value) as T
}

const DRAFT_COLUMNS = [
  'projectId', 'assigner', 'assignerTask', 'cwd', 'permission',
  'assignee', 'assigneeTask', 'assigneeInstance', 'assigneeMeta',
  'source', 'sourceInstance', 'assignedAt',
] as const

export function recordFromDraft(incoming: IssueDraft, now: number, seedCreatedAt?: number): IssueRecord {
  const record: IssueRecord = {
    id: newIssueId(),
    status: 'pending',
    title: incoming.title,
    detail: incoming.detail,
    urgency: incoming.urgency,
    workspaceId: incoming.workspaceId,
    assignerMeta: projectMeta(incoming.assignerMeta, incoming.title, incoming.detail),
    createdAt: incoming.createdAt ?? seedCreatedAt ?? now,
    updatedAt: now,
  }
  const cells = record as unknown as Record<string, unknown>
  for (const column of DRAFT_COLUMNS) {
    const value = incoming[column]
    if (value !== undefined) cells[column] = value
  }
  replaceDependencies(record, incoming.dependsOn)
  return record
}

// Remote draft → local record. These are pure; persistence and queueing stay in IssueStore.

const MIRROR_COLUMNS = [
  'projectId', 'assigner', 'assignerTask', 'cwd', 'permission',
  'assignee', 'assigneeInstance', 'assigneeMeta', 'source', 'sourceInstance',
] as const

// The remote side means "absent = clear", so a missing value deletes the local column.
export function copyMirrorColumns(target: IssueRecord, incoming: RemoteIssueDraft): void {
  const cells = target as unknown as Record<string, unknown>
  for (const column of MIRROR_COLUMNS) {
    const value = incoming[column]
    if (value === undefined) Reflect.deleteProperty(cells, column)
    else cells[column] = value
  }
}

// An empty dependency list and no list mean the same thing.
export function replaceDependencies(record: IssueRecord, dependsOn: readonly string[] | undefined): void {
  if (dependsOn === undefined || dependsOn.length === 0) {
    Reflect.deleteProperty(record, 'dependsOn')
    return
  }
  record.dependsOn = [...dependsOn]
}

/**
 * An online issue with no local counterpart becomes a full record.
 *
 * `createdAt` uses the online value because the issue existed long before it was pulled;
 * `updatedAt` records this sync round, which is all the ledger can honestly say.
 */
export function remoteRecord(incoming: RemoteIssueDraft, now: number): IssueRecord {
  const record: IssueRecord = {
    id: incoming.id,
    ...(incoming.projectId === undefined ? {} : { projectId: incoming.projectId }),
    title: incoming.title,
    detail: incoming.detail,
    urgency: incoming.urgency,
    status: incoming.status ?? 'pending',
    assignerMeta: projectMeta(incoming.assignerMeta, incoming.title, incoming.detail),
    workspaceId: incoming.workspaceId,
    createdAt: incoming.createdAt ?? now,
    updatedAt: now,
  }
  copyMirrorColumns(record, incoming)
  replaceDependencies(record, incoming.dependsOn)
  return record
}

/**
 * Overwrite mirror fields on a mergeable record.
 *
 * Returns `undefined` when nothing changed, so the caller can skip the write. Local-only
 * fields (`status`, `assigneeTask`, `assignedAt`, router bookkeeping) are never touched, and
 * absent nullable columns are cleared.
 */
export function mergeRemoteRecord(
  saved: IssueRecord,
  incoming: RemoteIssueDraft,
  now: number,
): IssueRecord | undefined {
  const meta = projectMeta(incoming.assignerMeta, incoming.title, incoming.detail)
  const mirrorDirty = MIRROR_COLUMNS.some(column => column === 'assigneeMeta'
    // Each normalization creates a fresh object, so a reference comparison would rewrite on
    // every tick.
    ? !metaEquals(saved.assigneeMeta, incoming.assigneeMeta)
    : saved[column] !== incoming[column])
  const coreDirty = saved.title !== incoming.title
    || saved.detail !== incoming.detail
    || saved.workspaceId !== incoming.workspaceId
    || saved.urgency !== incoming.urgency
    || !metaEquals(saved.assignerMeta, meta)
    || !sameDependencies(saved.dependsOn, incoming.dependsOn)
  if (!coreDirty && !mirrorDirty) return undefined

  const next: IssueRecord = {
    ...structuredClone(saved),
    title: incoming.title,
    detail: incoming.detail,
    workspaceId: incoming.workspaceId,
    urgency: incoming.urgency,
    assignerMeta: meta,
    updatedAt: now,
  }
  copyMirrorColumns(next, incoming)
  replaceDependencies(next, incoming.dependsOn)
  return next
}

// Arrays compare by element; their references are always different.
export function sameDependencies(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  const left = a ?? []
  const right = b ?? []
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false
  }
  return true
}

// Meta objects are tiny, so JSON comparison is cheaper than a hand-written deep compare.
export function metaEquals(a: IssueMeta | undefined, b: IssueMeta | undefined): boolean {
  if (a === undefined || b === undefined) return a === b
  return JSON.stringify(a) === JSON.stringify(b)
}
