/**
 * JSONL comment codec: line and object decoding, clamping, and tolerant field extraction.
 *
 * @module dsh-magica-castboard/host/ledger/comment-codec
 */
import { COMMENT_SIDES } from './link-types.ts'
import { isPlainObject } from './ledger-support.ts'
import {
  THREAD_AUTHOR_TYPES,
  type CommentSide,
  type ThreadComment,
  type ThreadCommentAuthorType,
} from '../model.ts'

const AUTHOR_TYPE_SET: ReadonlySet<string> = new Set(THREAD_AUTHOR_TYPES)
const SIDE_SET: ReadonlySet<string> = new Set(COMMENT_SIDES)

export const MAX_COMMENT_BODY = 4000

const SYSTEM_PARAMS_KEPT = 20
const SYSTEM_KEY_MAX = 100

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function stampOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function decodeParams(raw: unknown): Record<string, string> | undefined {
  if (!isPlainObject(raw)) return undefined
  const kept = Object.entries(raw)
    .filter(([key, value]) => key.length <= SYSTEM_KEY_MAX && typeof value === 'string')
    .slice(0, SYSTEM_PARAMS_KEPT)
  return Object.fromEntries(kept) as Record<string, string>
}

function decodeExtras(source: Record<string, unknown>): Partial<ThreadComment> {
  const extras: Partial<ThreadComment> = {}
  const threadId = textOf(source.threadId)
  const author = textOf(source.author)
  const systemKey = textOf(source.systemKey)
  if (threadId !== undefined) extras.threadId = threadId
  if (author !== undefined) extras.author = author
  if (systemKey !== undefined) extras.systemKey = systemKey
  return extras
}

/**
 * A line that does not decode is reported as `undefined`; the reader counts and skips it.
 */
export function decodeComment(raw: unknown): ThreadComment | undefined {
  const source = isPlainObject(raw) ? raw : undefined
  if (source === undefined) return undefined
  const id = textOf(source.id)
  const body = textOf(source.body)
  const createdAt = stampOf(source.createdAt)
  if (id === undefined || body === undefined || createdAt === undefined) return undefined

  const params = decodeParams(source.systemParams)
  const clipped = body.length > MAX_COMMENT_BODY ? body.slice(0, MAX_COMMENT_BODY) : body
  return {
    id,
    body: clipped,
    createdAt,
    role: typeof source.role === 'string' && SIDE_SET.has(source.role) ? source.role as CommentSide : null,
    authorType: typeof source.authorType === 'string' && AUTHOR_TYPE_SET.has(source.authorType)
      ? source.authorType as ThreadCommentAuthorType
      : 'user',
    // Missing origin defaults to remote: resending is worse than not sending. Normal writes
    // always set it explicitly.
    origin: source.origin === 'local' ? 'local' : 'remote',
    ...decodeExtras(source),
    ...(params === undefined ? {} : { systemParams: params }),
  }
}

export function decodeLine(line: string): ThreadComment | undefined {
  try {
    return decodeComment(JSON.parse(line))
  } catch {
    return undefined
  }
}
