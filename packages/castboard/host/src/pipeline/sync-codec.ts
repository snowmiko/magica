/**
 * Pure parsing and projection helpers for remote issues pulled by the sync service.
 *
 * @module dsh-magica-castboard/host/pipeline/sync-codec
 */
import { MAX_TITLE } from '../rules.ts'
import type { IssueMeta, PermissionMode, RemoteMergeReport } from '../model.ts'
import type { RemoteIssue } from './merge.ts'

const PERMISSION_MODES: readonly PermissionMode[] = ['read-only', 'workspace-write', 'danger-full-access']

/**
 * Shared-library issue fields visible to the sync layer; project/lineage/meta columns are only used for local persistence.
 */
export interface RemoteIssueView extends RemoteIssue {
  /** Project path (the only field that can locate a project across instances). */
  cwd?: string
  /** Permission value as received (`''` / `null` = follow this machine). */
  permission?: string
  assigner?: string
  /** Dispatcher lineage. */
  assignerTask?: string
  /** Assignee lineage. */
  assigneeTask?: string
  sourceInstance?: string
  assignerMeta?: IssueMeta | string | null
  assigneeMeta?: IssueMeta | string | null
  /** Dependency list value: array, JSON string or `null` (the server stores it without judging). */
  dependsOn?: readonly string[] | string | null
}

export interface SyncTickResult {
  fetched: number
  /** Count that passed local pre-filtering and are worth claiming. */
  claimable: number
  claimed: number
  inserted: number
  updated: number
  skipped: number
  unchanged: number
  rejected: number
  error?: string
}

export function emptySyncTick(): SyncTickResult {
  return { fetched: 0, claimable: 0, claimed: 0, inserted: 0, updated: 0, skipped: 0, unchanged: 0, rejected: 0 }
}

export function applyMergeReport(base: SyncTickResult, report: RemoteMergeReport): SyncTickResult {
  return {
    ...base,
    inserted: report.inserted.length,
    updated: report.updated.length,
    skipped: report.skipped.length,
    unchanged: report.unchanged.length,
    rejected: report.rejected.length,
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** A value exists only when non-empty after trim (a nullable online column may be `null` or `''`). */
export function text(raw: string | null | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined
  const value = raw.trim()
  return value.length > 0 ? value : undefined
}

export function clampTitle(raw: string): string {
  const title = raw.trim()
  return title.length > MAX_TITLE ? title.slice(0, MAX_TITLE) : title
}

export function metaText(meta: IssueMeta | undefined, key: string): string | undefined {
  if (meta === undefined) return undefined
  const value = meta[key]
  return typeof value === 'string' ? text(value) : undefined
}

/**
 * Parse an online meta column.
 *
 * The convention is a JSON object string, but the server stores it as plain text: bad JSON, arrays and plain text all
 * count as absent, so downstream only needs to handle "object" and "absent".
 */
export function parseMeta(raw: IssueMeta | string | null | undefined): IssueMeta | undefined {
  if (typeof raw === 'string') {
    const value = text(raw)
    if (value === undefined) return undefined
    try {
      const parsed = JSON.parse(value) as unknown
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
      return parsed as IssueMeta
    } catch {
      return undefined
    }
  }
  if (raw === null || raw === undefined || Array.isArray(raw)) return undefined
  return raw
}

/**
 * Normalize the dependency list: always `string[]`.
 *
 * The wire value may be an array, a JSON string or `null`; a bad shape counts as "no dependencies" (the server only stores it).
 */
export function parseDependsOn(raw: readonly string[] | string | null | undefined): string[] {
  let rows: readonly unknown[] = []
  if (Array.isArray(raw)) {
    rows = raw
  } else if (typeof raw === 'string') {
    const value = raw.trim()
    if (value === '') return []
    try {
      const parsed = JSON.parse(value) as unknown
      if (Array.isArray(parsed)) rows = parsed
    } catch {
      return []
    }
  }
  const ids: string[] = []
  for (const item of rows) {
    if (typeof item !== 'string') continue
    const id = item.trim()
    if (id !== '' && !ids.includes(id)) ids.push(id)
  }
  return ids
}

export function parsePermission(raw: string | null | undefined): PermissionMode | undefined {
  const value = text(raw)
  return value !== undefined && (PERMISSION_MODES as readonly string[]).includes(value)
    ? (value as PermissionMode)
    : undefined
}

/**
 * Online request -> ledger title, **always non-empty**.
 *
 * Title is a required field of the creation API and is normally available; `summary`, the first body line and the
 * first 8 characters of the id are fallbacks for rows written before the convention existed and external sources that
 * do not write meta as agreed. The ledger requires a non-empty title, so this fallback chain is mandatory.
 */
export function titleOf(id: string, meta: IssueMeta | undefined, view: RemoteIssueView): string {
  const explicit = metaText(meta, 'title') ?? metaText(meta, 'summary') ?? text(view.title)
  if (explicit !== undefined) return clampTitle(explicit)
  const body = metaText(meta, 'detail') ?? metaText(meta, 'description') ?? text(view.detail)
  if (body !== undefined) {
    const firstLine = text(body.split(/\r?\n/, 1)[0])
    if (firstLine !== undefined) return clampTitle(firstLine)
  }
  return id.slice(0, 8)
}

/**
 * Online request → ledger body: `detail`, then `description`, then unformatted meta text, so information is not lost.
 */
export function detailOf(meta: IssueMeta | undefined, view: RemoteIssueView): string {
  const structured = metaText(meta, 'detail') ?? metaText(meta, 'description') ?? text(view.detail)
  if (structured !== undefined) return structured
  return text(typeof view.assignerMeta === 'string' ? view.assignerMeta : undefined) ?? ''
}
