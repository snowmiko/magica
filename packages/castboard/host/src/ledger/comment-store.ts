/**
 * Comment log for one anchor, stored as `comments/<anchorId>.jsonl`.
 *
 * The anchor is `task.issueId ?? task.id`. Keeping comments in their own append-only file
 * makes an append O(1) regardless of how large the task or issue ledger grows.
 *
 * Each line is one compact JSON object, and lines are never reordered. Every anchor has one
 * serial channel, so concurrent appends cannot interleave half lines. A line is appended and
 * fsynced before its id is added to the in-memory set, which means a failed write can still
 * be retried. Reads skip malformed and over-long lines and sort by `createdAt`. Duplicate
 * detection uses an in-process `Set<commentId>` built on first access.
 *
 * @module dsh-magica-castboard/host/ledger/comment-store
 */
import { mkdir, open, readFile, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { isValidId } from './paths.ts'
import { type CommentOrigin, type ThreadComment, type ThreadCommentAuthorType } from '../model.ts'
import { decodeLine } from './comment-codec.ts'
import { errorMessage as explain, gateOpen, logWarning as warn } from './ledger-support.ts'

export type { CommentOrigin, ThreadComment, ThreadCommentAuthorType }
export { THREAD_AUTHOR_TYPES } from '../model.ts'
export { MAX_COMMENT_BODY } from './comment-codec.ts'

const COMMENTS_DIR = 'comments'

/** Longer than this and the line is certainly corrupt, not merely a big comment. */
export const MAX_COMMENT_LINE = 64 * 1024

export interface CommentStoreOptions {
  dir: string
  /**
   * Read-only hosts must not append: two processes writing the same append-only file would
   * interleave lines.
   */
  canWrite?: () => boolean
}

interface AnchorChannel {
  tail: Promise<unknown>
  known?: Set<string>
}

export class CommentStore {
  private readonly commentsDir: string
  private readonly writePredicate: () => boolean
  private readonly anchorChannels = new Map<string, AnchorChannel>()

  constructor(options: CommentStoreOptions) {
    this.commentsDir = join(options.dir, COMMENTS_DIR)
    this.writePredicate = options.canWrite ?? (() => true)
  }

  writable(): boolean {
    return gateOpen(this.writePredicate)
  }

  /**
   * Append comments, skipping ids that are already on disk.
   *
   * Deduplication belongs here because overlapping poll windows and concurrent tool calls
   * both submit the same comment.
   *
   * @returns Only the comments actually written, which is what the caller should deliver.
   */
  async append(anchorId: string, comments: readonly ThreadComment[]): Promise<ThreadComment[]> {
    this.ensureAnchorId(anchorId)
    if (comments.length === 0) return []
    return this.enqueueOnChannel(anchorId, async () => {
      this.ensureWritable()
      const known = await this.knownCommentIds(anchorId)
      const fresh = comments.filter(comment => !known.has(comment.id))
      if (fresh.length === 0) return []
      await this.appendLines(anchorId, fresh)
      // Register ids only after the write lands; otherwise one failure would mark these
      // comments as processed forever.
      for (const comment of fresh) known.add(comment.id)
      return fresh
    })
  }

  /** Ascending `createdAt`; same-millisecond rows keep their append order. */
  async list(anchorId: string): Promise<ThreadComment[]> {
    this.ensureAnchorId(anchorId)
    return this.enqueueOnChannel(anchorId, () => this.readAnchor(anchorId))
  }

  async seenIds(anchorId: string): Promise<ReadonlySet<string>> {
    this.ensureAnchorId(anchorId)
    return this.enqueueOnChannel(anchorId, () => this.knownCommentIds(anchorId))
  }

  async has(anchorId: string, commentId: string): Promise<boolean> {
    this.ensureAnchorId(anchorId)
    return this.enqueueOnChannel(anchorId, async () => (await this.knownCommentIds(anchorId)).has(commentId))
  }

  /** Delete the whole log, used when a card is purged. */
  async remove(anchorId: string): Promise<boolean> {
    this.ensureAnchorId(anchorId)
    return this.enqueueOnChannel(anchorId, async () => {
      this.channelFor(anchorId).known = undefined
      const target = this.commentFileOf(anchorId)
      let missing = false
      try {
        await unlink(target)
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code !== 'ENOENT') throw error
        missing = true
      }
      return !missing
    })
  }

  private async readAnchor(anchorId: string): Promise<ThreadComment[]> {
    const text = await this.readLogText(anchorId)
    if (text === undefined) return []
    const rows: ThreadComment[] = []
    let skipped = 0
    for (const line of text.split('\n')) {
      if (line === '') continue
      if (line.length > MAX_COMMENT_LINE) {
        skipped += 1
        continue
      }
      const comment = decodeLine(line)
      if (comment === undefined) {
        skipped += 1
        continue
      }
      rows.push(comment)
    }
    if (skipped > 0) warn('comments-partial', `${anchorId}: 跳过 ${String(skipped)} 行不可读内容`)
    // V8's sort is stable, so the same millisecond keeps append order.
    return rows.sort((left, right) => left.createdAt - right.createdAt)
  }

  private async readLogText(anchorId: string): Promise<string | undefined> {
    try {
      return await readFile(this.commentFileOf(anchorId), 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        warn('comments-unreadable', `${anchorId}: ${explain(error)}`)
      }
      return undefined
    }
  }

  private async appendLines(anchorId: string, comments: readonly ThreadComment[]): Promise<void> {
    const target = this.commentFileOf(anchorId)
    await mkdir(dirname(target), { recursive: true })
    const payload = comments.map(comment => `${JSON.stringify(comment)}\n`).join('')
    const handle = await open(target, 'a')
    try {
      await handle.appendFile(payload, 'utf8')
      // Persisted-before-delivered depends on this fsync: losing the line on a power cut
      // means the comment is neither shown nor sent.
      await handle.sync()
    } finally {
      await handle.close()
    }
  }

  // Must stay inside the serial channel; otherwise concurrent appends each build their own
  // copy of the id set.
  private async knownCommentIds(anchorId: string): Promise<Set<string>> {
    const channel = this.channelFor(anchorId)
    if (channel.known !== undefined) return channel.known
    const loaded = new Set<string>()
    for (const comment of await this.readAnchor(anchorId)) loaded.add(comment.id)
    channel.known = loaded
    return loaded
  }

  // The anchor becomes part of a file name, so the whitelist comes first; otherwise `../x`
  // would be a delete-any-file primitive.
  private ensureAnchorId(anchorId: string): void {
    if (!isValidId(anchorId)) throw new Error(`invalid comment anchor id: ${anchorId}`)
  }

  private ensureWritable(): void {
    if (this.writable()) return
    throw new Error('comment store is read-only here: another dsh web instance holds the storage lease')
  }

  private commentFileOf(anchorId: string): string {
    return join(this.commentsDir, `${anchorId}.jsonl`)
  }

  private channelFor(anchorId: string): AnchorChannel {
    const existing = this.anchorChannels.get(anchorId)
    if (existing !== undefined) return existing
    const created: AnchorChannel = { tail: Promise.resolve() }
    this.anchorChannels.set(anchorId, created)
    return created
  }

  /**
   * Queue work on the anchor's channel.
   *
   * A channel that only served reads and never built an id set is removed when idle, so
   * anchors do not accumulate forever.
   */
  private enqueueOnChannel<T>(anchorId: string, job: () => Promise<T>): Promise<T> {
    const channel = this.channelFor(anchorId)
    const outcome = channel.tail.then(job, job)
    const idle = outcome.then(() => undefined, () => undefined)
    channel.tail = idle
    void idle.then(() => {
      if (channel.tail !== idle) return
      if (channel.known !== undefined) return
      if (this.anchorChannels.get(anchorId) === channel) this.anchorChannels.delete(anchorId)
    })
    return outcome
  }
}

/**
 * Failure-tolerant `append` for delivery and upload paths.
 *
 * The comment already exists on disk, so a failed write only weakens resend idempotency and
 * should not break the caller. First-write paths call `append` and handle the error.
 */
export async function appendCommentsQuiet(
  store: CommentStore,
  anchorId: string,
  comments: readonly ThreadComment[],
  what: string,
): Promise<ThreadComment[]> {
  return store.append(anchorId, comments).catch((error: unknown) => {
    warn('comments-append-failed', `${what} ${anchorId}: ${explain(error)}`)
    return []
  })
}
