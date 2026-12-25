/**
 * Execution session pool: the session handles held by this process and the turns they
 * are running.
 *
 * Two tables with different jobs:
 *
 * | table | key | lifetime |
 * |---|---|---|
 * | `runs` | execution record id | turn start → settlement finally |
 * | `sessions` | session id / card id | retained while the card is in progress / awaiting review |
 *
 * **Session retention is decided by card status, not by whether the current turn has
 * finished.** A card awaiting review must keep its session because the acceptance
 * context sits in dsh's `next-step` memory queue and is gone as soon as the session is
 * disposed; a person must also be able to keep asking follow-ups on the same session.
 * The pool therefore never evicts by count and releases at only three moments: the card
 * leaves those two columns, the plugin unloads, or the same card starts another turn
 * (its handle is replaced by a new one).
 *
 * @module dsh-magica-castboard/host/exec/session-pool
 */
import type { SessionHandle } from './engine-contract.ts'
import { errorMessage, writeEvent } from './engine-helpers.ts'

interface RetainedSession {
  taskId: string
  sessionId: string
  handle: SessionHandle
}

export class SessionPool {
  private readonly activeRuns = new Map<string, SessionHandle>()
  private readonly sessionIndex = new Map<string, RetainedSession>()
  private readonly taskIndex = new Map<string, RetainedSession>()

  /** Second observation of the concurrency cap. */
  inFlight(): number {
    return this.activeRuns.size
  }

  isRunningHandle(handle: SessionHandle): boolean {
    for (const current of this.activeRuns.values()) {
      if (current === handle) return true
    }
    return false
  }

  isRunningSession(sessionId: string): boolean {
    const retained = this.sessionIndex.get(sessionId)
    return retained === undefined ? false : this.isRunningHandle(retained.handle)
  }

  owns(sessionId: string): boolean {
    return this.sessionIndex.has(sessionId)
  }

  get(sessionId: string): SessionHandle | undefined {
    return this.sessionIndex.get(sessionId)?.handle
  }

  handleOfRun(executionId: string): SessionHandle | undefined {
    return this.activeRuns.get(executionId)
  }

  registerRun(executionId: string, handle: SessionHandle): void {
    this.activeRuns.set(executionId, handle)
  }

  finishRun(executionId: string): void {
    this.activeRuns.delete(executionId)
  }

  /**
   * Replaces and disposes the handle it supersedes when the same card starts another
   * turn: retention is per card, and two sessions for one card would let "Run" reuse a
   * stale one. Re-registering the same handle is idempotent.
   */
  async retain(taskId: string, sessionId: string, handle: SessionHandle): Promise<void> {
    const previous = this.taskIndex.get(taskId)
    if (previous !== undefined && previous.sessionId !== sessionId) {
      await this.release(previous.sessionId, previous.handle, `卡片又开了一轮，替换会话 ${previous.sessionId}`)
    }
    const existing = this.sessionIndex.get(sessionId)
    if (existing !== undefined && existing.handle !== handle) {
      // The same session now has a new handle (re-registered after resuming from the
      // ledger): drop the one it replaced as well.
      await this.release(sessionId, existing.handle, '同一会话换了新句柄')
    }
    const entry: RetainedSession = { taskId, sessionId, handle }
    this.sessionIndex.set(sessionId, entry)
    this.taskIndex.set(taskId, entry)
  }

  /**
   * Identity is checked by handle: the same card can settle and immediately start a new
   * handle under the same sessionId, so deleting by id would kill the new handle.
   */
  async release(sessionId: string, handle: SessionHandle, reason: string): Promise<boolean> {
    const current = this.sessionIndex.get(sessionId)
    if (current === undefined || current.handle !== handle) return false
    this.sessionIndex.delete(sessionId)
    if (this.taskIndex.get(current.taskId) === current) this.taskIndex.delete(current.taskId)
    writeEvent('info', 'session-released', `${sessionId}：${reason}（之后再追问会从台账续跑）`)
    // Must await: if the same session is woken right afterwards, the facade's
    // "must not resume a live session" check would still see it alive (SESSION_LIVE),
    // and that turn would end as "no turn/end observed".
    try {
      await handle.dispose()
    } catch (error) {
      writeEvent('warn', 'session-release-failed', `${sessionId}: ${errorMessage(error)}`)
    }
    return true
  }

  entries(): readonly RetainedSession[] {
    return [...this.sessionIndex.values()]
  }

  /**
   * Unload: reclaim every handle and every running turn.
   *
   * The same handle may appear in both `runs` and `bySession`; de-duplicate before
   * disposing so it is not released twice. Remains synchronous (callers use it as an
   * ordinary disposer); each dispose carries its own catch.
   */
  disposeAll(): void {
    const handles = new Set<SessionHandle>([
      ...this.activeRuns.values(),
      ...[...this.sessionIndex.values()].map(entry => entry.handle),
    ])
    this.activeRuns.clear()
    this.sessionIndex.clear()
    this.taskIndex.clear()
    for (const handle of handles) {
      try {
        void handle.dispose().catch((error: unknown) => {
          writeEvent('error', 'session-dispose-failed', errorMessage(error))
        })
      } catch (error) {
        writeEvent('error', 'session-dispose-failed', errorMessage(error))
      }
    }
  }
}
