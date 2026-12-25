/**
 * Issue-dispatch argument parsing, normalization and small conversion helpers.
 *
 * @module dsh-magica-castboard/host/tools/issue-codec
 */
import { eventLog } from '../shared/event-log.ts'
import { isValidId, type IssueMeta } from '../model.ts'
import {
  asPermission,
  asUrgency,
  normalizeAcceptanceStrategies,
  normalizeChecklistTexts,
  normalizeExecution,
} from '../rules.ts'
import { ERR, ToolError } from './task-tools.ts'

/** Dispatching runs in the background; a failure here must not take the caller's turn down. */
export function warn(event: string, detail: string): void {
  eventLog('warn', event, detail)
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Fold an arbitrary exception into a tool error with a stable code.
 *
 * Validation errors are rethrown as they are (the host renders them to the model); a read-only
 * ledger maps to `forbidden`, and any other unknown exception maps to `invalid_input` — what the
 * model needs is a reason it can act on.
 */
export function fail(error: unknown): never {
  if (error instanceof ToolError) throw error
  if (error instanceof Error && error.name === 'ReadOnlyError') {
    throw new ToolError(ERR.forbidden, error.message)
  }
  throw new ToolError(ERR.invalidInput, messageOf(error))
}

/** Says why there is no data instead of returning an empty list that looks like "nothing exists". */
export function degraded(error: string): { ok: false; degraded: true; error: string } {
  return { ok: false, degraded: true, error }
}

export function requiredText(raw: unknown, where: string): string {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (text === '') throw new Error(`${where} 必填（非空字符串）`)
  return text
}

export function optionalText(raw: unknown, where: string): string | undefined {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'string') throw new Error(`${where} 必须是字符串`)
  const text = raw.trim()
  return text === '' ? undefined : text
}

export function assignerMetaOf(raw: unknown, where: string): IssueMeta {
  if (raw === undefined || raw === null) return {}
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`${where}.assignerMeta 必须是对象`)
  }
  return { ...(raw as Record<string, unknown>) } as IssueMeta
}

/**
 * Validate the optional planning keys carried by `assignerMeta`.
 *
 * `cron` means "this issue should become a scheduled card"; omission is queue.
 * `checklist` is plain text on the issue side and becomes `{id,text,checked:false}`
 * only when the issue is converted. `acceptanceStrategies` uses the same full
 * snapshot shape as a task so a card can consume it without resolving local ids.
 */
export function planningMetaOf(meta: IssueMeta, where: string): IssueMeta {
  const out: IssueMeta = { ...meta }
  if ('cron' in out) {
    const raw = out.cron
    if (raw === undefined || raw === null || raw === '') {
      delete out.cron
    } else if (typeof raw !== 'string') {
      throw new Error(`${where}.assignerMeta.cron 必须是字符串`)
    } else {
      const cron = raw.trim()
      if (cron === '') delete out.cron
      else out.cron = normalizeExecution({ mode: 'scheduled', cron }).cron
    }
  }
  if ('checklist' in out) {
    const checklist = normalizeChecklistTexts(out.checklist)
    if (checklist === undefined || checklist.length === 0) delete out.checklist
    else out.checklist = checklist
  }
  if ('acceptanceStrategies' in out) {
    const raw = out.acceptanceStrategies
    if (raw === undefined || raw === null) {
      delete out.acceptanceStrategies
    } else if (!Array.isArray(raw)) {
      throw new Error(`${where}.assignerMeta.acceptanceStrategies 必须是数组`)
    } else {
      const strategies = normalizeAcceptanceStrategies(raw)
      if (strategies === undefined) {
        if (raw.length > 0) throw new Error(`${where}.assignerMeta.acceptanceStrategies 没有有效项`)
        delete out.acceptanceStrategies
      } else {
        out.acceptanceStrategies = strategies
      }
    }
  }
  return out
}

export function projectIdOf(raw: unknown, where: string): number {
  const value = typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : raw
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${where}.projectId 必填（正整数，来自 castboard_issue_groups 的 id）`)
  }
  return value
}

export function attachmentsOf(raw: unknown, where: string): string[] | undefined {
  if (raw === undefined || raw === null) return undefined
  if (!Array.isArray(raw)) throw new Error(`${where}.attachments 必须是文件路径数组`)
  const paths: string[] = []
  raw.forEach((item, index) => {
    const path = typeof item === 'string' ? item.trim() : ''
    if (path === '') throw new Error(`${where}.attachments[${index}] 必须是非空文件路径`)
    paths.push(path)
  })
  return paths.length === 0 ? undefined : paths
}

export function refOf(raw: unknown, where: string): string | undefined {
  const ref = optionalText(raw, `${where}.ref`)
  if (ref === undefined) return undefined
  if (/\s/.test(ref)) throw new Error(`${where}.ref 不能含空白（收到 "${ref}"）`)
  return ref
}

export function dependsOnRefsOf(raw: unknown, where: string): string[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw new Error(`${where}.dependsOn 必须是字符串数组`)
  const refs: string[] = []
  raw.forEach((item, index) => {
    if (typeof item !== 'string' || item.trim() === '') {
      throw new Error(`${where}.dependsOn[${index}] 必须是非空字符串`)
    }
    const ref = item.trim()
    if (!refs.includes(ref)) refs.push(ref)
  })
  return refs
}

/**
 * Normalize a project key: a number (the type `castboard_issue_groups` returns for `id`) or its string form.
 *
 * Shared-library project keys are positive integers; a pure digit string folds into a number here,
 * and any other string is passed downstream unchanged for it to judge.
 */
export function projectKeyOf(primary: unknown, alias: unknown): number | string {
  const raw = primary === undefined || primary === null || primary === '' ? alias : primary
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) throw new Error(`projectId 必须是正整数（收到 ${String(raw)}）`)
    return Math.trunc(raw)
  }
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (text === '') throw new Error('projectId 必填 —— 传 castboard_issue_groups 返回的数字 id')
  return /^\d+$/.test(text) ? Number(text) : text
}

/**
 * Comment ids that can be used as attachment targets.
 *
 * Local rows use the comment's own id (the publish key) and remote rows carry the cloud
 * `commentId`, so both are valid `targetId`s. Old rows without an id are skipped rather
 * than querying an empty target.
 */
export function commentIdsOf(comments: readonly unknown[]): string[] {
  const ids: string[] = []
  const seen = new Set<string>()
  for (const item of comments) {
    if (item === null || typeof item !== 'object') continue
    const id = (item as { id?: unknown }).id
    if (typeof id !== 'string' || id === '' || !isValidId(id) || seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  return ids
}
