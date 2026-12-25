/**
 * Mappers from shared-library issue comments to worklab and tool shapes.
 *
 * @module dsh-magica-castboard/host/assembly/comment-mappers
 */
import type { SdkIssueComment } from '../pipeline/sdk-face.ts'
import type { WorklabComment } from '../pipeline/worklab.ts'
import type { UpstreamIssueComment } from '../tools/index.ts'

// Fall back to the author type and then a placeholder when the account is missing.
export function commentAuthor(comment: SdkIssueComment): string {
  const author = comment.author?.trim() ?? ''
  if (author !== '') return author
  const type = comment.authorType?.trim() ?? ''
  return type === '' ? '（未署名）' : type
}

// The shared library reports epoch milliseconds; the UI wants readable ISO timestamps.
export function commentAt(comment: SdkIssueComment): string | undefined {
  const createdAt = comment.createdAt
  return typeof createdAt === 'number' && Number.isFinite(createdAt) && createdAt > 0
    ? new Date(createdAt).toISOString()
    : undefined
}

export function toReferenceComment(comment: SdkIssueComment): WorklabComment {
  const at = commentAt(comment)
  return {
    author: commentAuthor(comment),
    content: comment.body,
    ...(at === undefined ? {} : { at }),
  }
}

export function toUpstreamComment(comment: SdkIssueComment): UpstreamIssueComment {
  const at = commentAt(comment)
  return {
    id: comment.id,
    author: commentAuthor(comment),
    content: comment.body,
    createdAt: comment.createdAt,
    ...(at === undefined ? {} : { at }),
    ...(comment.role === undefined ? {} : { role: comment.role }),
    ...(comment.authorType === undefined ? {} : { authorType: comment.authorType }),
  }
}
