/**
 * Tolerant decoder for one link-table row.
 *
 * @module dsh-magica-castboard/host/ledger/link-codec
 */
import { isEmptyLink, type IssueLink } from './link-types.ts'
import { isPlainObject } from './ledger-support.ts'

const TEXT_COLUMNS = ['assignerSessionId', 'assigneeTaskId', 'assigneeSessionId'] as const

const TIME_COLUMNS = ['lastSeenAt', 'lastCommentAt', 'assignerPendingSince', 'assigneePendingSince'] as const

/**
 * Best-effort decode: unusable fields and empty records are dropped.
 *
 * A damaged link table only loses routing targets for a while; the comments are still in
 * jsonl, and the next write restores the record.
 */
export function decodeLink(raw: unknown): IssueLink | undefined {
  if (!isPlainObject(raw)) return undefined
  const link: IssueLink = {}
  for (const column of TEXT_COLUMNS) {
    const value = raw[column]
    if (typeof value === 'string' && value.length > 0) link[column] = value
  }
  for (const column of TIME_COLUMNS) {
    const value = raw[column]
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) link[column] = value
  }
  return isEmptyLink(link) ? undefined : link
}
