/**
 * Comment inbox: pulls comment deltas by an ascending cursor and delivers only the rows newly persisted this tick.
 *
 * ## One request + one cursor
 *
 * The comment table has an auto-increment primary key, so the server can return deltas by key:
 *
 * ```text
 * fetchPage({ sinceId: max(0, cursor - COMMENT_OVERLAP), limit: 500 })
 * ```
 *
 * The interest set is filtered locally instead of putting issue ids in the request: `IN` misses the index on a large
 * table, and the request count would grow with the number of watched issues. Each pull starts at
 * `cursor - COMMENT_OVERLAP` to cover transactions committing during the last tick (the constant must stay below the
 * server's page limit, otherwise one page could miss rows); duplicate rows are handled by comment-stream id
 * deduplication.
 *
 * ## Discipline
 *
 * | Rule | Reason |
 * |---|---|
 * | Single flight | Never start a second tick while a tick is still in flight, so a slow network cannot pile up requests |
 * | Advance the cursor only on success | On failure the next tick pulls the same range and id deduplication covers it |
 * | Deliver only rows persisted this tick | The persistence return value is idempotent-deduplicated, so rows persisted in the overlap window are not delivered again |
 * | Retry debts first every tick | Purely local work, so it still runs when the network is down; it answers "is anything owed from last time" |
 * | Disabled channel runs no tick at all | Not a single request; local comments are still written and uploaded |
 * | Read the interval every tick | A settings change takes effect next tick without a restart or re-arm |
 *
 * @module dsh-magica-castboard/host/pipeline/inbox
 */
import type { CommentOrigin, ThreadComment } from '../ledger/comment-store.ts'
import { DEFAULT_COMMENT_POLL_MS, MAX_COMMENT_POLL_MS, MIN_COMMENT_POLL_MS } from '../rules.ts'
import type { CommentDraft } from './thread.ts'
import {
  asAuthorType,
  asSide,
  countCommentRows as countRows,
  errorMessage as errorText,
  groupCommentsBy as groupBy,
  toCommentDraft as toDraft,
  unrefTimerHandle as unrefTimer,
} from './inbox-codec.ts'

/**
 * Each fetch starts from `cursor - OVERLAP`, covering transactions still being committed.
 *
 * It must be **smaller than the server's single-page limit** (observed 50 rows): the window is
 * only `OVERLAP + page limit` wide, so once `OVERLAP >= page limit` it can never reach new
 * comments after the cursor — the inbox stays at `written=0` and the cursor spins in place
 * forever (hit in production).
 */
export const COMMENT_OVERLAP = 10

export const COMMENT_PAGE_LIMIT = 500

export interface RemoteComment {
  readonly commentId: string
  readonly issueId: string
  readonly body: string
  readonly createdAt: number
  /** Cloud role; missing / unknown is treated as `assigner`. */
  readonly role?: string | null
  /** Cloud author type; unknown is treated as `user`. */
  readonly authorType?: string | null
  readonly author?: string
}

export interface CommentPage {
  readonly items: readonly RemoteComment[]
  /** Server start key for the next tick (largest id processed this tick). */
  readonly nextSinceId: number
}

export interface CommentIngestFace {
  ingest(anchorId: string, drafts: readonly CommentDraft[]): Promise<ThreadComment[]>
}

export interface CommentDelivererFace {
  deliver(source: CommentOrigin, anchorId: string, comments: readonly ThreadComment[]): Promise<void>
  retryPending(): Promise<number>
}

export interface CommentCursorFace {
  load(): Promise<void>
  /** Largest processed comment id (0 = never pulled). */
  current(): number
  /** Advance the cursor (forward only). */
  advance(id: number): void
}

export interface IssueCommentInboxDeps {
  /**
   * Interest set: only comments for these issues are collected.
   *
   * Assembled by the wiring layer (relation table + running cards + claimed issues not yet turned into cards), and
   * read every tick because the relation table may gain entries between ticks.
   */
  readonly interest: () => ReadonlySet<string>
  readonly fetchPage: (query: { sinceId: number; limit: number }) => Promise<CommentPage>
  readonly thread: CommentIngestFace
  readonly deliverer: CommentDelivererFace
  readonly cursor: CommentCursorFace
  /**
   * Wake the interaction coordinator after new rows are persisted.
   *
   * Correctness still comes from the coordinator's reconcile pass; this only removes the
   * extra polling delay for a remote `answered` comment.
   */
  readonly onIngested?: (anchorId: string, added: readonly ThreadComment[]) => Promise<void>
  /** Channel switch (board setting `commentsEnabled`); enabled by default. */
  readonly enabled?: () => boolean
  /**
   * Storage-lease gate: only the owner polls, because polling writes the comment stream.
   *
   * Omitted = always allowed (tests); the wiring layer passes `lease.isOwner`.
   */
  readonly canPoll?: () => boolean
  readonly now?: () => number
  /** Fixed polling interval (ms); `intervalOf` wins when provided. */
  readonly intervalMs?: number
  /** Live interval provider (board setting `commentPollMs`); called once per tick. */
  readonly intervalOf?: () => number | undefined
  readonly setTimer?: (callback: () => void, delayMs: number) => unknown
  readonly clearTimer?: (handle: unknown) => void
  readonly log?: (level: 'info' | 'warn', event: string, detail?: unknown) => void
}

export interface InboxTickResult {
  /** How many rows this tick fetched (including those outside the interest set). */
  fetched: number
  /** How many rows were really newly persisted. */
  written: number
  /** How many issues were delivered (one batch counts once). */
  delivered: number
  advanced: boolean
}

/**
 * In-process cumulative metrics (reset on restart).
 *
 * They answer only three operational questions: is the channel alive (`ticks` / `lastTickAt`), does it fetch
 * (`fetched` / `written`), and does it deliver (`delivered` / `failures`).
 */
export interface InboxMetrics {
  ticks: number
  failures: number
  fetched: number
  written: number
  delivered: number
  /** Time of the last tick; `undefined` = never completed successfully. */
  lastTickAt?: number
  lastError?: string
}

export class IssueCommentInbox {
  private readonly options: IssueCommentInboxDeps
  private timerHandle: unknown
  private closed = false
  /** Single flight: the tick currently in progress. */
  private currentTick: Promise<InboxTickResult> | undefined
  private readonly counters: InboxMetrics = { ticks: 0, failures: 0, fetched: 0, written: 0, delivered: 0 }

  constructor(options: IssueCommentInboxDeps) {
    this.options = options
  }

  metrics(): InboxMetrics {
    return { ...this.counters }
  }

  /**
   * Start polling (idempotent).
   *
   * Uses self-rescheduling `setTimeout` rather than `setInterval`: the interval is read every tick, so a settings change
   * applies next tick without a restart or a ledger listener to re-arm.
   */
  start(): void {
    if (this.closed || this.timerHandle !== undefined) return
    this.scheduleNext()
  }

  stop(): void {
    this.closed = true
    if (this.timerHandle === undefined) return
    this.cancelTimer(this.timerHandle)
    this.timerHandle = undefined
  }

  /**
   * Run one tick (single flight: returns the same promise while one is in flight).
   *
   * @returns The result of this tick.
   */
  tick(): Promise<InboxTickResult> {
    this.currentTick ??= this.runInboxTick().finally(() => { this.currentTick = undefined })
    return this.currentTick
  }

  private async runInboxTick(): Promise<InboxTickResult> {
    const idle: InboxTickResult = { fetched: 0, written: 0, delivered: 0, advanced: false }
    if (this.closed) return idle
    // With the comment channel off, send no request at all. Local writes and cloud uploads are unaffected.
    if (!this.isChannelEnabled()) return idle
    // Only the lease owner may poll: a secondary host writing the same jsonl would interleave lines.
    if (!this.isOwnerAllowed()) return idle

    // Retry debts first: it is purely local work, so it runs before fetch and still works when the network is down.
    await this.retryDebts()
    await this.options.cursor.load()

    const sinceId = Math.max(0, this.options.cursor.current() - COMMENT_OVERLAP)
    let page: CommentPage
    try {
      page = await this.options.fetchPage({ sinceId, limit: COMMENT_PAGE_LIMIT })
    } catch (error) {
      // A failed pull does not advance the cursor: the next tick re-pulls the same range and the stream deduplicates by id.
      this.recordFailure('inbox.fetch-failed', error)
      return idle
    }

    // Read the interest set **after** the fetch: an issue that became interesting while the request
    // was in flight must still be filtered in, not skipped for one more tick.
    let interest: ReadonlySet<string>
    try {
      interest = this.options.interest()
    } catch (error) {
      this.recordFailure('inbox.interest-failed', error)
      return idle
    }

    // Filter the interest set locally: the server only returns deltas by primary key.
    const fresh = page.items.filter(item => interest.has(item.issueId))
    const ingested = await this.ingestForAnchor(fresh)
    // Any anchor failing to persist means the cursor does not advance; the next tick re-pulls and successful anchors deduplicate by id.
    if (!ingested.failed) this.options.cursor.advance(page.nextSinceId)
    await this.notifyAnchors(ingested.added)
    const delivered = await this.deliverForAnchor(ingested.added)

    const result: InboxTickResult = {
      fetched: page.items.length,
      written: countRows(ingested.added),
      delivered,
      advanced: !ingested.failed && page.nextSinceId > sinceId,
    }
    this.counters.ticks += 1
    this.counters.fetched += result.fetched
    this.counters.written += result.written
    this.counters.delivered += result.delivered
    this.counters.lastTickAt = this.currentTime()
    this.counters.lastError = undefined
    if (result.fetched > 0 || result.written > 0) this.writeLog('info', 'inbox.tick', result)
    return result
  }

  private scheduleNext(): void {
    if (this.closed) return
    this.timerHandle = this.setTimer(() => {
      this.timerHandle = undefined
      void this.tick()
        .catch((error: unknown) => { this.writeLog('warn', 'inbox.tick-failed', errorText(error)) })
        .finally(() => { this.scheduleNext() })
    }, this.pollInterval())
    unrefTimer(this.timerHandle)
  }

  private pollInterval(): number {
    let configured: number | undefined
    try {
      configured = this.options.intervalOf?.()
    } catch {
      configured = undefined
    }
    const value = configured ?? this.options.intervalMs ?? DEFAULT_COMMENT_POLL_MS
    if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_COMMENT_POLL_MS
    return Math.min(MAX_COMMENT_POLL_MS, Math.max(MIN_COMMENT_POLL_MS, Math.round(value)))
  }

  /** Whether the channel is enabled (a settings read failure counts as disabled: better no requests than stray ones). */
  private isChannelEnabled(): boolean {
    if (this.options.enabled === undefined) return true
    try {
      return this.options.enabled() !== false
    } catch (error) {
      this.recordFailure('inbox.settings-failed', error)
      return false
    }
  }

  /** Whether this process holds the storage lease (a throwing predicate counts as "no"). */
  private isOwnerAllowed(): boolean {
    if (this.options.canPoll === undefined) return true
    try {
      return this.options.canPoll() !== false
    } catch (error) {
      this.recordFailure('inbox.lease-failed', error)
      return false
    }
  }

  /** Redelivery at the start of each tick; failures only log and do not block the tick. */
  private async retryDebts(): Promise<void> {
    try {
      await this.options.deliverer.retryPending()
    } catch (error) {
      this.writeLog('warn', 'inbox.retry-failed', errorText(error))
    }
  }

  /**
   * Persist per issue bucket (one append per issue's batch).
   *
   * @returns The rows really newly written per issue, and whether any persistence failed.
   */
  private async ingestForAnchor(
    items: readonly RemoteComment[],
  ): Promise<{ added: Map<string, ThreadComment[]>; failed: boolean }> {
    const added = new Map<string, ThreadComment[]>()
    let failed = false
    for (const [anchorId, group] of groupBy(items, item => item.issueId)) {
      try {
        const rows = await this.options.thread.ingest(anchorId, group.map(toDraft))
        if (rows.length > 0) added.set(anchorId, rows)
      } catch (error) {
        // One issue failing to persist must not void the whole tick, but the cursor still must not advance; the next tick re-pulls.
        failed = true
        this.writeLog('warn', 'inbox.ingest-failed', { anchorId, error: errorText(error) })
      }
    }
    return { added, failed }
  }

  /**
   * Deliver comments newly persisted this tick (one delivery per issue).
   *
   * Delivery failure does not affect the cursor: the comments are already in the jsonl, and the deliverer catches up via debts.
   */
  private async deliverForAnchor(added: ReadonlyMap<string, ThreadComment[]>): Promise<number> {
    let delivered = 0
    for (const [anchorId, rows] of added) {
      if (rows.length === 0) continue
      try {
        await this.options.deliverer.deliver('remote', anchorId, rows)
        delivered += 1
      } catch (error) {
        this.writeLog('warn', 'inbox.deliver-failed', { anchorId, error: errorText(error) })
      }
    }
    return delivered
  }

  /**
   * Notify the coordinator after persistence, before delivery.
   *
   * Failures only log: the comments are already stored, and the coordinator's safety tick
   * still reconciles them.
   */
  private async notifyAnchors(added: ReadonlyMap<string, ThreadComment[]>): Promise<void> {
    const hook = this.options.onIngested
    if (hook === undefined) return
    for (const [anchorId, rows] of added) {
      if (rows.length === 0) continue
      try {
        await hook(anchorId, rows)
      } catch (error) {
        this.writeLog('warn', 'inbox.on-ingested-failed', { anchorId, error: errorText(error) })
      }
    }
  }

  private recordFailure(event: string, error: unknown): void {
    this.counters.failures += 1
    this.counters.lastError = errorText(error)
    this.writeLog('warn', event, this.counters.lastError)
  }

  private currentTime(): number {
    return this.options.now?.() ?? Date.now()
  }

  private setTimer(callback: () => void, delayMs: number): unknown {
    if (this.options.setTimer !== undefined) return this.options.setTimer(callback, delayMs)
    const handle = setTimeout(callback, delayMs)
    handle.unref?.()
    return handle
  }

  private cancelTimer(handle: unknown): void {
    if (this.options.clearTimer !== undefined) {
      this.options.clearTimer(handle)
      return
    }
    clearTimeout(handle as ReturnType<typeof setTimeout>)
  }

  private writeLog(level: 'info' | 'warn', event: string, detail?: unknown): void {
    this.options.log?.(level, event, detail)
  }
}
