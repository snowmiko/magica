/**
 * Pure row conversion and grouping helpers for the comment inbox.
 *
 * @module dsh-magica-castboard/host/pipeline/inbox-codec
 */
import { THREAD_AUTHOR_TYPES, type ThreadComment, type ThreadCommentAuthorType } from '../ledger/comment-store.ts'
import type { CommentSide } from '../ledger/link-types.ts'
import type { CommentDraft } from './thread.ts'
import type { RemoteComment } from './inbox.ts'

export function toCommentDraft(item: RemoteComment): CommentDraft {
  return {
    id: item.commentId,
    body: item.body,
    createdAt: item.createdAt,
    // Unknown direction (web write / history) stays `null`, not `assigner`: delivery routes
    // `null` to the executor anyway, but the stored row must keep the cloud's fact.
    role: asSide(item.role),
    authorType: asAuthorType(item.authorType),
    ...(item.author === undefined || item.author === '' ? {} : { author: item.author }),
  }
}

/**
 * Normalize the cloud role: only an explicit value counts; everything else (missing,
 * hand-written on the web) stays unknown.
 */
export function asSide(role: string | null | undefined): CommentSide | null {
  return role === 'assignee' || role === 'assigner' ? role : null
}

/** Normalize the cloud author type (unknown -> `user`). */
export function asAuthorType(value: string | null | undefined): ThreadCommentAuthorType {
  if (typeof value === 'string' && (THREAD_AUTHOR_TYPES as readonly string[]).includes(value)) {
    return value as ThreadCommentAuthorType
  }
  return 'user'
}

export function groupCommentsBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const item of items) {
    const key = keyOf(item)
    const bucket = out.get(key)
    if (bucket === undefined) out.set(key, [item])
    else bucket.push(item)
  }
  return out
}

export function countCommentRows(added: ReadonlyMap<string, ThreadComment[]>): number {
  let total = 0
  for (const rows of added.values()) total += rows.length
  return total
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function unrefTimerHandle(handle: unknown): void {
  ;(handle as { unref?: () => void } | undefined)?.unref?.()
}
