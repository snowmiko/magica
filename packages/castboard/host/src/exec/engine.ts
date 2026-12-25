/**
 * Execution engine: the full path of one execution from trigger to settlement.
 *
 * This module imports no session implementation: session capability is injected as
 * `SessionsFace` (in production, the agent-registry adapter in `agent-sessions.ts`), so
 * the execution state machine can be covered exhaustively by unit tests and the
 * constraint "sessions go through the agent executor" lives in the interface.
 *
 * Four invariants:
 *
 * 1. **The gate completes within one mutate**: create the execution record, flip
 *    `in_progress`, check the concurrency cap. Two overlapping triggers (double click,
 *    scheduler colliding with manual) let only one through.
 * 2. **`applySettlement` is the only state-landing exit**: it only touches `running`
 *    records and is naturally idempotent.
 * 3. **Session retention follows card status**: keep while in progress / awaiting
 *    review; release only after leaving (see `session-pool.ts`).
 * 4. **Zombie cleanup only judges executions left by another process**: those started
 *    by this process are never killed by mistake.
 *
 * Two more rules tied directly to product semantics:
 *
 * - cards from `im` do not consume a concurrency slot;
 * - failures / cancellations **never** auto-retry; `releasedAt` is consumed when a run
 *   starts, so the scheduler cannot release the same window again.
 *
 * @module dsh-magica-castboard/host/exec/engine
 */
import {
  ACCEPTANCE_ROUND_INSTRUCTION,
  ISSUE_COMMENTS_SECTION,
  TASK_ACCEPTANCE_SECTION,
  TASK_DISPATCH_SECTION,
  buildContexts,
  castboardAcceptanceXml,
  userInstruction,
  type TaskAttachment,
} from '../context/index.ts'
import type { LinkStore } from '../ledger/link-store.ts'
import type { ThreadComment } from '../ledger/comment-store.ts'
import type { TaskStore } from '../ledger/task-store.ts'
import { anchorOf } from '../pipeline/thread.ts'
import { resolveDefaultModel } from '../shared/default-model.ts'
import {
  DEFAULT_MAX_CONCURRENT,
  DEFAULT_PERMISSION,
  isImSource,
  type AcceptanceStrategy,
  type CancelRequestResult,
  type ExecutionRecord,
  type ExecutionReport,
  type PermissionMode,
  type RunRequestResult,
  type TaskRecord,
  type TurnSettlementLike,
} from '../model.ts'
import { newExecutionId } from '../rules.ts'
import { spillExecutionError } from './error-file.ts'
import type { TaskContextRegistry, TaskSectionRegistry } from './task-contexts.ts'
import { SessionPool } from './session-pool.ts'
import {
  applySettlement,
  revertToTodo,
  settlePlan,
  type SystemCommentDraft,
  type SystemCommentSink,
} from './settlement.ts'
import type {
  ContextEntry,
  ContextForm,
  ExecutionDeps,
  LiveAgentFace,
  ResumeSessionOptions,
  SessionHandle,
  SessionModel,
  SessionStateLike,
  SessionsFace,
  StartSessionOptions,
  ThreadFace,
  WorkspaceFace,
} from './engine-contract.ts'
import {
  buildContextMessage,
  composeUserMessage,
  errorMessage,
  keepsSession,
  latestSessionId,
  releasesSession,
  resolveSteerableAgent,
  wakeSessionIdOf,
  writeEvent,
  type SteerableAgent,
} from './engine-helpers.ts'

export type {
  ContextEntry,
  ContextForm,
  ExecutionDeps,
  LiveAgentFace,
  ResumeSessionOptions,
  SessionHandle,
  SessionModel,
  SessionStateLike,
  SessionsFace,
  StartSessionOptions,
  ThreadFace,
  WorkspaceFace,
} from './engine-contract.ts'
export { buildContextMessage, keepsSession, releasesSession } from './engine-helpers.ts'

export class ExecutionService {
  private readonly options: ExecutionDeps
  private readonly sessionPool = new SessionPool()
  /** Comments already delivered in references (anchor → max createdAt; 0 = none). */
  private readonly referenceWatermarks = new Map<string, number>()
  private readonly activeTurns = new Set<Promise<unknown>>()
  /** Acceptance turn that could not start because concurrency was full: re-run after a slot frees (see `drainDeferredAcceptance`). */
  private readonly deferredAcceptance = new Set<string>()
  private closed = false

  constructor(options: ExecutionDeps) {
    this.options = options
  }

  /**
   * Synchronous by contract (used as an ordinary disposer). Each dispose is
   * fire-and-forget with its own catch; the pool is cleared regardless.
   */
  dispose(): void {
    this.closed = true
    this.sessionPool.disposeAll()
    this.referenceWatermarks.clear()
  }

  inFlight(): number {
    return this.sessionPool.inFlight()
  }

  async waitForIdle(): Promise<void> {
    while (this.activeTurns.size > 0) {
      await Promise.allSettled([...this.activeTurns])
    }
  }

  private recordCommentWatermark(anchorId: string, comments: readonly ThreadComment[]): void {
    const newest = comments.reduce((max, comment) => Math.max(max, comment.createdAt), 0)
    this.referenceWatermarks.set(anchorId, newest)
  }

  /** How far this turn's references delivered comments (0 = none). */
  commentsSeededUntil(anchorId: string): number {
    return this.referenceWatermarks.get(anchorId) ?? 0
  }

  private systemCommentSink(): SystemCommentSink | undefined {
    const thread = this.options.thread
    if (thread === undefined) return undefined
    return {
      addSystem: (anchorId, draft) => thread.addSystem(anchorId, draft),
      hasFrom: async (anchorId, sessionId) =>
        (await thread.list(anchorId)).some(comment => comment.threadId === sessionId),
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Comment direct push / new-comment wake-up
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * `running` must come from dsh's `Agent.status`: our pool only knows sessions castboard
   * started, while a session opened in the GUI is never in it. A followup sent to a
   * running session is silently dropped by the driver.
   */
  liveAgentOf(sessionId: string): LiveAgentFace | undefined {
    const handle = this.sessionPool.get(sessionId)
    const agent = resolveSteerableAgent(this.options.ctx, sessionId)
    if (handle === undefined && agent === undefined) return undefined
    return {
      running: agent?.status === 'running' || this.isRunningSession(sessionId),
      push: entry => this.deliverContextTo(sessionId, handle, agent, entry),
      inject: entries => {
        try {
          return handle?.injectContext?.(entries) ?? false
        } catch {
          return false
        }
      },
      followUp: text => {
        try {
          return agent?.followup?.(text)
        } catch {
          return undefined
        }
      },
    }
  }

  // idle → followup (start a turn; the queue is otherwise unread). running → steer at
  // the next step boundary, which also avoids the driver retiring between status and
  // send. Otherwise → inject and wait for a wake-up. Send only the context message
  // itself; an extra "see below" stacks up or wastes a step.
  private deliverContextTo(
    sessionId: string,
    handle: SessionHandle | undefined,
    agent: SteerableAgent | undefined,
    entry: ContextEntry,
  ): { ok: true } | { ok: false; error: string } {
    if (agent !== undefined) {
      const message = buildContextMessage(entry.name, entry.text, entry.form, entry.summary)
      try {
        if (agent.status === 'idle' && agent.followup !== undefined) {
          // Use the same producer-owned source as the running/steer branch so the
          // GUI title stays "task message", not the generic "execution request".
          agent.followup(message)
          return { ok: true }
        }
        if (agent.status === 'running') {
          // Running turns only see injected context at the next step boundary; use
          // steer so the named context interrupts this turn immediately.
          if (agent.steer !== undefined) {
            agent.steer(message)
            return { ok: true }
          }
          if (handle !== undefined && typeof handle.injectContext === 'function') {
            return handle.injectContext([entry])
              ? { ok: true }
              : { ok: false, error: 'context injection returned false' }
          }
        }
        if (agent.inject !== undefined) {
          agent.inject(message)
          writeEvent('warn', 'comment-push-fallback', `${sessionId}: status=${agent.status ?? 'unknown'}，退回 inject`)
          return { ok: true }
        }
      } catch (error) {
        return { ok: false, error: errorMessage(error) }
      }
    }
    if (handle !== undefined && typeof handle.injectContext === 'function') {
      try {
        return handle.injectContext([entry]) ? { ok: true } : { ok: false, error: 'context injection returned false' }
      } catch (error) {
        return { ok: false, error: errorMessage(error) }
      }
    }
    return { ok: false, error: 'session is alive but exposes no followup / steer / inject' }
  }

  /**
   * Wake a disposed session because new comments arrived on the source issue.
   *
   * It runs as an ordinary auxiliary turn: card status is untouched (terminal cards
   * still accept delivery) and the session is retained like any other, so interaction
   * answerers stay installed across wakes.
   */
  async wakeForComment(
    taskId: string,
    commentsXml?: string,
    /** Exact cold session to resume; used when the task has no execution record yet. */
    resumeSessionId?: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      const context = commentsXml === undefined || commentsXml === ''
        ? undefined
        : [{
            name: ISSUE_COMMENTS_SECTION,
            text: commentsXml,
            form: 'notice' as const,
            summary: 'New comments on the source issue',
          }]
      // A live retained session wakes with the comments as its single named-context
      // message. If the session has to be resumed, omit the user prompt and pass the
      // same context: spellbook then calls agent.followup(pluginMessage), so the GUI
      // shows the injected context instead of an old "see below" follow-up bubble.
      const result = await this.launchExecution(
        taskId,
        'issue-comment',
        undefined,
        true,
        context,
        context,
        resumeSessionId,
      )
      return result.ok ? { ok: true } : { ok: false, error: result.error }
    } catch (error) {
      return { ok: false, error: errorMessage(error) }
    }
  }

  /**
   * Interject into the turn that is currently running. This is not a new execution:
   * no execution record, no card status change.
   */
  async steer(taskId: string, text: string): Promise<{ ok: true; sessionId: string } | { ok: false; error: string }> {
    const task = this.options.tasks.get(taskId)
    if (task === undefined || task.trashedAt !== undefined) return { ok: false, error: `no task ${taskId}` }
    // Prefer the one that is running; otherwise fall back to the most recent execution
    // with a session.
    const running = [...task.executions].reverse().find(execution => execution.outcome === 'running')
    const sessionId = running?.sessionId ?? latestSessionId(task)
    if (sessionId === undefined) return { ok: false, error: 'this task has no session to steer' }
    const agent = resolveSteerableAgent(this.options.ctx, sessionId)
    if (agent === undefined || typeof agent.steer !== 'function') {
      return { ok: false, error: `session ${sessionId} is not live in this host` }
    }
    try {
      agent.steer(composeUserMessage(text))
      return { ok: true, sessionId }
    } catch (error) {
      return { ok: false, error: errorMessage(error) }
    }
  }

  /** The pool's `runs` table is the only proof that this process is driving the handle. */
  isRunningSession(sessionId: string): boolean {
    return this.sessionPool.isRunningSession(sessionId)
  }

  /**
   * An orphan session (opened in the GUI) cannot be resumed through the facade — that
   * hits `SESSION_LIVE` — so it can only be injected.
   */
  ownsSession(sessionId: string): boolean {
    return this.sessionPool.owns(sessionId)
  }

  private async dropSession(sessionId: string, handle: SessionHandle, reason: string): Promise<boolean> {
    return await this.sessionPool.release(sessionId, handle, reason)
  }

  /**
   * Releases once a card leaves in progress / awaiting review. A running turn is left
   * alone; review keeps the session because its acceptance context lives in memory.
   */
  watchReleases(): () => void {
    return this.options.tasks.subscribe((change) => {
      if (change.kind !== 'task-moved' && change.kind !== 'task-updated' && change.kind !== 'task-deleted') return
      for (const task of change.tasks) {
        if (!releasesSession(task)) continue
        const sessionId = latestSessionId(task)
        if (sessionId === undefined) continue
        const handle = this.sessionPool.get(sessionId)
        if (handle === undefined) continue
        if (this.sessionPool.isRunningHandle(handle)) continue
        // The subscription callback is synchronous: it can only fire here; inside,
        // dispose is awaited to preserve ordering.
        void this.dropSession(sessionId, handle, `卡片已进入 ${task.status}`)
      }
    })
  }

  async archiveSessions(sessionId: string): Promise<void> {
    if (this.options.archiveSession === undefined) throw new Error('当前宿主没有会话归档能力')
    await this.options.archiveSession(sessionId)
  }

  /**
   * Backs up {@link watchReleases}: a restart can miss subscription events, while a
   * periodic sweep collects leftover handles. Running handles are skipped.
   */
  async sweepSessions(): Promise<number> {
    let released = 0
    for (const entry of this.sessionPool.entries()) {
      if (this.sessionPool.isRunningHandle(entry.handle)) continue
      const task = this.options.tasks.get(entry.taskId)
      if (!releasesSession(task)) continue
      const reason = task === undefined
        ? '任务已不存在'
        : task.trashedAt !== undefined ? '任务已删除' : `卡片已进入 ${task.status}`
      if (await this.dropSession(entry.sessionId, entry.handle, reason)) released += 1
    }
    return released
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Public entry points
  // ───────────────────────────────────────────────────────────────────────────

  /** Manual button, drag into progress, scheduler tick, or dispatcher. */
  async run(taskId: string, trigger: ExecutionRecord['trigger'] = 'manual'): Promise<RunRequestResult> {
    return await this.launchExecution(taskId, trigger)
  }

  /**
   * Append a turn on the same session. Live handle → followup; gone → resume from the
   * ledger's sessionId; neither → a fresh execution. Settlement is the same as `run()`.
   */
  async followUp(taskId: string, text: string): Promise<RunRequestResult> {
    return await this.launchExecution(taskId, 'followup', text)
  }

  /**
   * Append an auxiliary turn that splits new issues out. Unlike {@link followUp}, this
   * is not another execution of the task, so the card stays in review.
   */
  async dispatch(taskId: string, text: string): Promise<RunRequestResult> {
    const task = this.options.tasks.get(taskId)
    if (task === undefined || task.trashedAt !== undefined) return { ok: false, error: `no task ${taskId}` }
    const lastSessionId = latestSessionId(task)
    if (lastSessionId === undefined) return { ok: false, error: 'no retained session for issue dispatch' }
    if (this.sessionPool.get(lastSessionId) === undefined && this.options.sessions?.resume === undefined) {
      return { ok: false, error: 'no retained session for issue dispatch' }
    }
    const context = [{
      name: TASK_DISPATCH_SECTION,
      text,
      form: 'notice' as const,
      summary: 'Task dispatch request',
    }]
    return await this.launchExecution(taskId, 'issue-dispatch', undefined, true, context, context)
  }

  /**
   * Injects first, then opens an auxiliary turn so the context is actually read;
   * injecting alone would leave it in the `next-step` queue forever. No claim, no card
   * status, and `acceptanceInjectedAt` stops it from looping.
   */
  async startAcceptanceRound(
    taskId: string,
    options: { inject?: boolean } = {},
  ): Promise<RunRequestResult> {
    try {
      // Automatic rounds are idempotent: the marker means this stay in review already ran
      // (or is running) one acceptance round. A manual round may be forced again.
      const task = this.options.tasks.get(taskId)
      if (task === undefined || task.trashedAt !== undefined) return { ok: false, error: `no task ${taskId}` }
      // No-op success: the caller ignores the ids (nothing was started).
      if (options.inject !== true && task.acceptanceInjectedAt !== undefined) {
        return { ok: true, executionId: '', sessionId: '' }
      }

      const xml = await this.acceptanceContextFor(taskId)
      if (xml === undefined) return { ok: true, executionId: '', sessionId: '' }

      // Automatic acceptance only makes sense on the retained session: its whole point is to
      // wake that session with the named context. A missing session is not silently replaced by
      // a user-instruction fallback; a manual trigger may still open one explicitly.
      const liveSessionId = latestSessionId(task)
      const live = liveSessionId === undefined ? undefined : this.sessionPool.get(liveSessionId)
      if (live === undefined && options.inject !== true) {
        writeEvent('warn', 'acceptance-round-no-session', `${taskId}: 保留会话已不在本进程，自动验收跳过（可手动触发）`)
        return { ok: false, error: 'no retained session for the automatic acceptance round' }
      }

      const context = [{
        name: TASK_ACCEPTANCE_SECTION,
        text: xml,
        form: 'notice' as const,
        summary: 'Acceptance round requested',
      }]
      // On a retained session this wakes the turn with the named context only (no user
      // message). Without a live session, `start` falls back to the instruction + context.
      const result = await this.launchExecution(
        taskId,
        'acceptance',
        ACCEPTANCE_ROUND_INSTRUCTION,
        true,
        context,
        context,
      )
      if (result.ok) await this.markAcceptanceContextInjected(taskId)
      else {
        writeEvent('warn', 'acceptance-round-not-started', `${taskId}: ${result.error}`)
        // Concurrency-full is worth waiting for: re-run as soon as a slot frees. Other failures (no retained session, task gone)
        // would give the same result however often retried, so they do not enter the queue.
        if (/concurrency limit/i.test(result.error)) this.deferredAcceptance.add(taskId)
      }
      return result
    } catch (error) {
      const message = errorMessage(error)
      writeEvent('warn', 'acceptance-round-failed', `${taskId}: ${message}`)
      return { ok: false, error: message }
    }
  }

  /**
   * Re-run acceptance turns that could not start because concurrency was full.
   *
   * Previously `startAcceptanceRound` was called once at the end of settlement; when full it only
   * logged and never retried, so cards stayed at `in_review` forever and their downstream
   * dependents never got unblocked (observed: H2 and I1 upstream both stuck). This retries after
   * every slot release; `start()` re-checks concurrency inside the lock, so extra attempts are
   * harmless.
   */
  private drainDeferredAcceptance(): void {
    if (this.deferredAcceptance.size === 0) return
    for (const taskId of [...this.deferredAcceptance]) {
      const task = this.options.tasks.get(taskId)
      // The card has already left in_review, or this round already ran: no need to re-run.
      if (task === undefined
        || task.trashedAt !== undefined
        || task.status !== 'in_review'
        || task.acceptanceInjectedAt !== undefined) {
        this.deferredAcceptance.delete(taskId)
        continue
      }
      void this.startAcceptanceRound(taskId)
        .then(result => {
          if (result.ok) this.deferredAcceptance.delete(taskId)
        })
        .catch(() => {
          // One card failing does not affect other pending cards; the next slot release retries it.
        })
    }
  }

  /** True when a settled card entered review and still needs its one acceptance round. */
  private requiresAcceptanceRound(taskId: string): boolean {
    const task = this.options.tasks.get(taskId)
    return task !== undefined
      && task.trashedAt === undefined
      && task.status === 'in_review'
      && task.acceptanceInjectedAt === undefined
      && (task.acceptanceStrategyIds?.length ?? 0) + (task.acceptanceStrategies?.length ?? 0) > 0
  }

  /** Acceptance XML to inject for this card; `undefined` unless it is in review with strategies attached. */
  private async acceptanceContextFor(taskId: string): Promise<string | undefined> {
    const task = this.options.tasks.get(taskId)
    if (task === undefined || task.trashedAt !== undefined || task.status !== 'in_review') return undefined
    const ids = task.acceptanceStrategyIds ?? []
    const inline = task.acceptanceStrategies ?? []
    if (ids.length === 0 && inline.length === 0) return undefined
    let all: readonly AcceptanceStrategy[] = []
    if (ids.length > 0 && this.options.acceptanceStrategies !== undefined) {
      try {
        all = await this.options.acceptanceStrategies()
      } catch (error) {
        writeEvent('warn', 'acceptance-strategies-unreadable', `${taskId}: ${errorMessage(error)}`)
        all = []
      }
    }
    const chosen: AcceptanceStrategy[] = [
      ...ids
        .map(id => all.find(strategy => strategy.id === id))
        .filter((strategy): strategy is AcceptanceStrategy => strategy !== undefined),
      ...inline,
    ]
    if (chosen.length === 0) return undefined
    return castboardAcceptanceXml(task, chosen)
  }

  private async markAcceptanceContextInjected(taskId: string): Promise<void> {
    const now = this.options.now()
    await this.options.tasks.mutate('task-updated', (ledger) => {
      const target = ledger.tasks.find(record => record.id === taskId)
      if (target === undefined || target.acceptanceInjectedAt !== undefined) return undefined
      target.acceptanceInjectedAt = now
      target.updatedAt = now
      target.updatedBy = { kind: 'system' }
      return [target]
    }).catch((error: unknown) => {
      writeEvent('warn', 'acceptance-marker-failed', `${taskId}: ${errorMessage(error)}`)
    })
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Main flow
  // ───────────────────────────────────────────────────────────────────────────

  private resolveWorkspacePath(task: TaskRecord): { ok: true; path: string } | { ok: false; error: string } {
    if (this.options.workspaces === undefined) {
      return { ok: true, path: task.cwd ?? task.workspaceId }
    }
    const workspace = this.options.workspaces.get(task.workspaceId)
    if (workspace === undefined) {
      return { ok: false, error: `unknown workspace ${task.workspaceId}` }
    }
    return { ok: true, path: workspace.path ?? task.cwd ?? task.workspaceId }
  }

  private configuredConcurrency(): number | undefined {
    const configured = this.options.maxConcurrent
    if (typeof configured === 'function') {
      try {
        return configured()
      } catch {
        return undefined
      }
    }
    return configured
  }

  /** Task-pinned model wins over the default. */
  private pinnedModelOf(task: TaskRecord): SessionModel | undefined {
    if (task.model !== undefined) return { provider: task.model.provider, model: task.model.model }
    if (this.options.resolveDefaultModel !== undefined) {
      try {
        return this.options.resolveDefaultModel() ?? undefined
      } catch {
        return undefined
      }
    }
    return resolveDefaultModel(this.options.ctx)
  }

  /** Read the card's comment stream; failures are logged and read as empty. */
  private async threadCommentsOf(task: TaskRecord): Promise<readonly ThreadComment[]> {
    if (this.options.thread === undefined) return []
    try {
      return await this.options.thread.list(anchorOf(task))
    } catch (error) {
      writeEvent('warn', 'comments-read-failed', `${task.id}: ${errorMessage(error)}`)
      return []
    }
  }

  /** Attachments are material; an unreadable list must not block execution. */
  private async issueAttachmentsOf(issueId: string): Promise<readonly TaskAttachment[]> {
    if (this.options.attachmentsFor === undefined) return []
    try {
      return await this.options.attachmentsFor(issueId)
    } catch (error) {
      writeEvent('warn', 'execution-attachments-failed', `${issueId}: ${errorMessage(error)}`)
      return []
    }
  }

  /** Comment attachments are part of the task context; sync before building it. */
  private async syncCommentFilesOf(issueId: string | undefined, comments: readonly ThreadComment[]): Promise<void> {
    if (issueId === undefined || issueId === '' || this.options.syncCommentAttachments === undefined) return
    for (const comment of comments) {
      if (comment.origin === 'local') continue
      try {
        await this.options.syncCommentAttachments(issueId, comment.id)
      } catch (error) {
        writeEvent('warn', 'execution-comment-attachments-failed', `${issueId}/${comment.id}: ${errorMessage(error)}`)
      }
    }
  }

  private async emitSettled(taskId: string, executionId: string, sessionId: string): Promise<void> {
    if (this.options.onSettled === undefined) return
    const task = this.options.tasks.get(taskId)
    const record = task?.executions.find(entry => entry.id === executionId)
    if (task === undefined || record === undefined) return
    try {
      await this.options.onSettled({ task, record, sessionId })
    } catch (error) {
      writeEvent('warn', 'settlement-side-effect-failed', `${taskId}: ${errorMessage(error)}`)
    }
  }

  /**
   * Shared implementation of `run()`, `followUp()`, and the auxiliary rounds.
   *
   * @param followUpText - user message for an appended turn; omitted = new session.
   * @param assist - auxiliary turn; leaves card status alone.
   * @param extraContext - extra named context for this turn (also delivered on resume).
   */
  private async launchExecution(
    taskId: string,
    trigger: ExecutionRecord['trigger'],
    followUpText?: string,
    assist = false,
    extraContext?: readonly ContextEntry[],
    /** Wake the retained session with these named contexts instead of a user message. */
    namedContext?: readonly ContextEntry[],
    /** Exact cold session to resume when the task has no execution record yet. */
    resumeSessionId?: string,
  ): Promise<RunRequestResult> {
    if (this.closed) return { ok: false, error: 'execution service is disposed' }
    const task = this.options.tasks.get(taskId)
    if (task === undefined || task.trashedAt !== undefined) return { ok: false, error: `no task ${taskId}` }
    const workspace = this.resolveWorkspacePath(task)
    if (!workspace.ok) return { ok: false, error: workspace.error }

    const executionId = newExecutionId()
    const now = this.options.now()

    // ① Gate: capacity, reservation, and the status flip in one mutate. The reservation
    // condition is a running execution on this card (status is only its projection, so a
    // card dragged into progress by hand can still start).
    let gate: string | undefined
    try {
      await this.options.tasks.mutate('execution-recorded', (ledger) => {
        const target = ledger.tasks.find(record => record.id === taskId)
        if (target === undefined || target.trashedAt !== undefined) {
          gate = `no task ${taskId}`
          return undefined
        }
        // Abandoned cards must not be revived by any path: they are gone from the board
        // and the scheduler has dropped them from the armed set; this closes the narrow
        // window where a stale page snapshot clicks Run.
        if (target.status === 'abandoned') {
          gate = `task ${taskId} was abandoned`
          return undefined
        }
        if (target.executions.some(execution => execution.outcome === 'running')) {
          gate = 'task is already in progress'
          return undefined
        }
        // Check the cap here against the fresh ledger; a pre-check using pool size would
        // lag behind. Cards from im neither take a slot nor get blocked. The limit is
        // resolved from the settings file by the caller (`maxConcurrent` is a live getter).
        if (!isImSource(target.source)) {
          const limit = this.configuredConcurrency() ?? DEFAULT_MAX_CONCURRENT
          let running = 0
          for (const other of ledger.tasks) {
            if (isImSource(other.source)) continue
            for (const execution of other.executions) {
              if (execution.outcome === 'running') running += 1
            }
          }
          if (running >= limit) {
            gate = `execution concurrency limit reached (${String(running)}/${String(limit)} running)`
            return undefined
          }
        }
        target.executions.push({
          id: executionId,
          trigger,
          startedAt: this.options.now(),
          outcome: 'running',
          ...(target.agent === undefined ? {} : { requestedAgent: target.agent }),
          hostInstanceId: this.options.hostInstanceId,
          ...(this.options.hostPid !== undefined ? { hostPid: this.options.hostPid } : {}),
          ...(assist ? { assist: true } : {}),
        })
        if (!assist) {
          target.status = 'in_progress'
          // The release token is consumed once: leaving it behind would make the
          // scheduler treat a failed card returned to todo as another release window,
          // bypassing "failures do not retry automatically".
          delete target.releasedAt
          // Leaving review invalidates the injected marker; the next stay must inject again.
          delete target.acceptanceInjectedAt
        }
        target.updatedAt = this.options.now()
        target.updatedBy = { kind: 'system' }
        return [target]
      })
    } catch (error) {
      return { ok: false, error: errorMessage(error) }
    }
    if (gate !== undefined) return { ok: false, error: gate }

    // The source issue follows into running, but only the attempt that won the gate
    // notifies it.
    const issueId = this.options.tasks.get(taskId)?.issueId
    if (issueId !== undefined && issueId !== '') {
      try {
        this.options.onIssueRunning?.(issueId)
      } catch (error) {
        writeEvent('warn', 'issue-running-failed', `${issueId}: ${errorMessage(error)}`)
      }
    }
    // Wake on a retained session when either a user turn or named context was supplied.
    const retainedSessionId = wakeSessionIdOf(task, resumeSessionId)
    const wakesExisting = followUpText !== undefined || namedContext !== undefined
    const resumesExisting = wakesExisting && retainedSessionId !== undefined
    const seedComments = resumesExisting ? [] : await this.threadCommentsOf(task)
    // Record which comments this turn's references delivered; the deliverer uses it to de-duplicate.
    this.recordCommentWatermark(anchorOf(task), seedComments)
    if (!resumesExisting) await this.syncCommentFilesOf(issueId, seedComments)
    const attachments = issueId === undefined || issueId === '' ? [] : await this.issueAttachmentsOf(issueId)

    const sessions = this.options.sessions
    if (sessions === undefined) {
      await applySettlement(
        this.options.tasks,
        executionId,
        undefined,
        { outcome: 'failed', to: 'todo', error: 'no session facade configured' },
        now,
        assist,
        this.systemCommentSink(),
      ).catch(() => { /* best effort */ })
      return { ok: false, error: 'no session facade configured' }
    }

    let handle: SessionHandle
    let turn: Promise<TurnSettlementLike>
    const lastSessionId = retainedSessionId
    const live = lastSessionId === undefined ? undefined : this.sessionPool.get(lastSessionId)
    const resumeId = wakesExisting ? lastSessionId : undefined
    const model = this.pinnedModelOf(task)
    const permission = task.permission ?? DEFAULT_PERMISSION

    try {
      if (live !== undefined) {
        // A session still alive in this process must be reused: resuming a live
        // sessionId through the facade hits the "must not resume a live session" check
        // and errors out immediately.
        handle = live
        if (namedContext !== undefined) {
          // Context-only wake: the named context is the turn's initiating message, so there is
          // no user bubble and no need to inject the same context a second time.
          turn = handle.followupNamedContext(namedContext)
        } else {
          turn = handle.followUp(followUpText ?? userInstruction(task))
          // followup first, then inject: injection targets the `next-step` queue, so the
          // new turn has to exist first.
          if (extraContext !== undefined && extraContext.length > 0 && typeof handle.injectContext === 'function') {
            try {
              handle.injectContext(extraContext)
            } catch (error) {
              writeEvent('warn', 'comment-inject-failed', `${taskId}: ${errorMessage(error)}`)
            }
          }
        }
      } else {
        const canResume = resumeId !== undefined && sessions.resume !== undefined
        // Resume only delivers context when the caller passed extraContext; otherwise
        // the session log already holds the first-turn context and re-delivery would
        // duplicate it. A fresh session gets rules + references.
        const context = extraContext !== undefined && extraContext.length > 0
          ? extraContext
          : canResume
            ? undefined
            : buildContexts(
                await spillExecutionError(task, {
                  ...(this.options.cacheDir === undefined ? {} : { cacheDir: this.options.cacheDir }),
                  ...(issueId === undefined ? {} : { ownerId: issueId }),
                  log: (level, event, detail) => writeEvent(level, event, detail),
                }),
                workspace.path,
                attachments,
                seedComments,
              )
        // A named-context wake has no user turn: omit prompt and let spellbook call
        // agent.followup(pluginMessage) for each context entry.
        const prompt = followUpText
          ?? (canResume && namedContext !== undefined ? undefined : userInstruction(task))
        // Persona/collaboration rules from other plugins (IM assistant bridge) take the same path as `castboard-task-protocol`:
        // handed in as named context at session creation, so the first turn has them.
        const contributed = this.options.taskContexts?.collect(
          { task, ...(issueId === undefined ? {} : { issueId }) },
          (context ?? []).map(entry => entry.name),
          (level, event, detail) => writeEvent(level, event, detail),
        ) ?? []
        writeEvent('info', 'task-contexts-requested', `${taskId}: issue=${issueId ?? '-'}`
          + ` providers=${this.options.taskContexts?.size ?? 'none'} got=${contributed.length}`)
        // On resume **do not** send named context again: history already has it, and sending again
        // turns it into queued messages that pile up turn after turn (observed as "3 queued
        // messages" hanging forever). Resume relies on sections.
        const withContributed = contributed.length === 0 || canResume
          ? context
          : [...(context ?? []), ...contributed]
        if (contributed.length > 0) {
          writeEvent('info', 'task-contexts-contributed', `${taskId}: ${contributed.map(entry => entry.name).join('、')}`)
        }
        // Second leg: the same content as a system prompt section, present on create and resume — comes back automatically after compaction.
        const sections = this.options.taskSections?.collect(
          { task, ...(issueId === undefined ? {} : { issueId }) },
          [],
          (level, event, detail) => writeEvent(level, event, detail),
        ) ?? []
        if (sections.length > 0) {
          writeEvent('info', 'task-sections-contributed', `${taskId}: ${sections.map(section => section.name).join('、')}`)
        }
        const base: StartSessionOptions = {
          task,
          permission,
          ...(prompt !== undefined ? { prompt } : {}),
          ...(model !== undefined ? { model } : {}),
          ...(withContributed === undefined ? {} : { context: withContributed }),
          ...(sections.length === 0 ? {} : { sections }),
        }
        if (canResume) {
          handle = await sessions.resume!({ ...base, sessionId: resumeId })
        } else {
          handle = await sessions.start({ ...base, prompt: prompt ?? userInstruction(task) })
        }
        turn = handle.firstTurn
      }
    } catch (error) {
      const message = errorMessage(error)
      await applySettlement(
        this.options.tasks,
        executionId,
        undefined,
        { outcome: 'failed', to: 'todo', error: message.slice(0, 500) },
        this.options.now(),
        assist,
        this.systemCommentSink(),
      ).catch(() => { /* best effort */ })
      return { ok: false, error: message }
    }

    const sessionId = handle.id
    /**
     * Cancelled inside the startup window: tear down this attempt, but do not kill a
     * session that was already alive — an appended turn may be a session the user is using.
     */
    const releaseStarted = async (): Promise<void> => {
      // The turn's promise is no longer awaited; attach a handler to its rejection.
      void turn.catch(() => { /* abandoned */ })
      if (live !== undefined) {
        try {
          handle.cancel({ kind: 'hook', reason: 'castboard:startup-cancelled' })
        } catch {
          /* best effort */
        }
        return
      }
      try {
        await handle.dispose()
      } catch {
        /* best effort */
      }
    }

    // ② Recheck before registering: a cancel inside the startup window has already
    // settled the record, and a cancelled card must not get a live session — otherwise
    // the card sits in todo while the session burns tokens.
    let stillRunning = false
    try {
      stillRunning = await this.options.tasks.read(ledger =>
        ledger.tasks.some(record => record.executions.some(
          execution => execution.id === executionId && execution.outcome === 'running',
        )))
    } catch (error) {
      await releaseStarted()
      const message = errorMessage(error)
      writeEvent('warn', 'execution-recheck-failed', `${taskId}: ${message}`)
      // The record still says running when the recheck fails; settle it or the
      // concurrency slot stays occupied forever.
      await applySettlement(
        this.options.tasks,
        executionId,
        sessionId,
        { outcome: 'failed', to: 'todo', error: message.slice(0, 500) },
        this.options.now(),
        assist,
        this.systemCommentSink(),
      ).catch(() => { /* best effort */ })
      return { ok: false, error: message }
    }
    if (!stillRunning) {
      await releaseStarted()
      return { ok: false, error: 'cancelled during startup' }
    }

    // ③ One mutate records the sessionId and the claimer. It may write nothing (a
    // cancel arrived after the recheck); the session must not be registered then, or the
    // card sits in todo while the session runs.
    let registered = false
    try {
      const written = await this.options.tasks.mutate('execution-recorded', (ledger) => {
        const target = ledger.tasks.find(record => record.id === taskId)
        if (target === undefined) return undefined
        const execution = target.executions.find(entry => entry.id === executionId)
        if (execution === undefined || execution.outcome !== 'running') return undefined
        // Regular turns require in_progress (the gate just flipped it); auxiliary turns
        // stay in in_review, so allow them or every dispatch ends as "cancelled during
        // startup".
        if (execution.assist !== true && target.status !== 'in_progress') return undefined
        execution.sessionId = sessionId
        if (handle.agent !== undefined) {
          execution.agent = handle.agent
          // The registry already decided this; comparing the requested alias with the
          // canonical id here used to mark every alias-based run as a fallback.
          if (handle.agentFallback === true) execution.agentFallback = true
        } else if (target.agent !== undefined) {
          execution.agent = target.agent
        }
        // Auxiliary turns do not claim: they did not flip the card, and writing a claimer
        // would display the wrong status.
        if (execution.assist !== true) {
          target.claimedBy = sessionId
          target.claimedAt = this.options.now()
        }
        target.updatedAt = this.options.now()
        return [target]
      })
      registered = written.changed.length > 0
    } catch (error) {
      await releaseStarted()
      const message = errorMessage(error)
      writeEvent('error', 'execution-register-failed', `${taskId}: ${message}`)
      await applySettlement(
        this.options.tasks,
        executionId,
        sessionId,
        { outcome: 'failed', to: 'todo', error: message.slice(0, 500) },
        this.options.now(),
        assist,
        this.systemCommentSink(),
      ).catch(() => { /* best effort */ })
      return { ok: false, error: message }
    }
    if (!registered) {
      await releaseStarted()
      return { ok: false, error: 'cancelled during startup' }
    }

    // ④ Relationship table: the authoritative write for `assigneeSessionId`. A failed
    // write is only logged; startup reconciliation and fallback recomputation still
    // cover delivery, so it must not fail the turn.
    if (this.options.links !== undefined) {
      const linkIssueId = this.options.tasks.get(taskId)?.issueId
      if (linkIssueId !== undefined && linkIssueId !== '') {
        try {
          await this.options.links.patch(linkIssueId, { assigneeTaskId: taskId, assigneeSessionId: sessionId })
        } catch (error) {
          writeEvent('warn', 'execution-link-failed', `${linkIssueId}: ${errorMessage(error)}`)
        }
      }
    }

    // ⑤ Settlement observation: `kind` is the only truth about the outcome (see `settlePlan`).
    this.sessionPool.registerRun(executionId, handle)
    try {
      await this.sessionPool.retain(taskId, sessionId, handle)
    } catch (error) {
      writeEvent('warn', 'session-retain-failed', `${sessionId}: ${errorMessage(error)}`)
    }
    /** Machine-readable reason when the turn did not start (`SESSION_LIVE`, etc.). */
    let settlementErrorCode: string | undefined
    /** Whether this settlement left the card in review and needing its acceptance round. */
    let acceptancePending = false

    const settled = turn
      .then(async (settlement) => {
        if (settlement.kind === undefined) {
          const state = handle.getState?.()
          settlementErrorCode = state?.errorCode
          writeEvent(
            'warn',
            'settlement-no-turn-end',
            `${taskId}（${trigger}）: errorCode=${state?.errorCode ?? '-'} error=${state?.error ?? '-'}`,
          )
        }
        const landed = await applySettlement(
          this.options.tasks,
          executionId,
          sessionId,
          settlePlan(settlement),
          this.options.now(),
          assist,
          this.systemCommentSink(),
        )
        if (landed) await this.emitSettled(taskId, executionId, sessionId)
        // The card entered review: the acceptance round is a first-class auxiliary execution,
        // started below after this run releases its slot.
        acceptancePending = this.requiresAcceptanceRound(taskId)
      })
      .catch(async (error: unknown) => {
        writeEvent('error', 'settlement-threw', `${taskId}: ${errorMessage(error)}`)
        await applySettlement(
          this.options.tasks,
          executionId,
          sessionId,
          { outcome: 'failed', to: 'todo', error: '结算过程异常' },
          this.options.now(),
          assist,
          this.systemCommentSink(),
        ).catch((fallbackError: unknown) => {
          writeEvent('error', 'settlement-fallback-failed', `${taskId}: ${errorMessage(fallbackError)}`)
        })
      })
      .finally(async () => {
        try {
          this.sessionPool.finishRun(executionId)
          const settledTask = this.options.tasks.get(taskId)
          if (releasesSession(settledTask)) {
            await this.dropSession(sessionId, handle, settledTask === undefined ? '任务已不存在' : settledTask.trashedAt !== undefined ? '任务已删除' : `卡片已进入 ${settledTask.status}`)
          } else if (acceptancePending) {
            // Card stayed in review: run the acceptance round as a normal auxiliary execution
            // (own record, own settlement); it wakes the retained session with the named context.
            void this.startAcceptanceRound(taskId)
          }
          // A slot just freed: give previously concurrency-blocked acceptance a chance.
          this.drainDeferredAcceptance()
        } catch (error) {
          writeEvent('warn', 'settlement-cleanup-failed', `${taskId}: ${errorMessage(error)}`)
        }
      })

    this.activeTurns.add(settled)
    void settled.finally(() => { this.activeTurns.delete(settled) })
    return { ok: true, executionId, sessionId }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Cancel, reconcile, report
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Cancel the execution currently running on a card.
   *
   * Uses `cancel()` (aborts only the current turn, keeps the inbox) rather than dispose,
   * so the turn goes through normal settlement (`aborted` → `applySettlement`), the
   * single landing exit. The session survives in dsh and the card's session entry still
   * opens.
   */
  async cancel(taskId: string): Promise<CancelRequestResult> {
    const task = this.options.tasks.get(taskId)
    if (task === undefined) return { ok: false, error: `no task ${taskId}` }
    const running = [...task.executions].reverse().find(execution => execution.outcome === 'running')
    if (running === undefined) return { ok: false, error: 'no running execution' }

    const handle = this.sessionPool.handleOfRun(running.id)
    if (handle !== undefined) {
      try {
        handle.cancel({ kind: 'hook', reason: 'castboard:cancel' })
      } catch {
        /* best effort; the settlement observer still lands it */
      }
      return { ok: true, executionId: running.id }
    }

    // Inside the startup window (session created, not yet pooled): settle as cancelled;
    // start's recheck will see it and destroy the new session.
    await applySettlement(
      this.options.tasks,
      running.id,
      undefined,
      { outcome: 'cancelled', to: 'todo', error: '用户在启动阶段取消' },
      this.options.now(),
      running.assist === true,
      this.systemCommentSink(),
    ).catch((error: unknown) => {
      writeEvent('warn', 'startup-cancel-settle-failed', `${taskId}: ${errorMessage(error)}`)
    })
    return { ok: true, executionId: running.id }
  }

  /**
   * Startup reconciliation: a `running` execution left by another host process can never
   * settle (its observer died with that process), so mark it failed and return the card
   * to todo.
   *
   * Candidates come from the index's `hasRunning` flag, then go through the unified
   * write one at a time. `hostInstanceId` is minted per build (pid + uuid), so only the
   * executions recorded by *this* instance are skipped; a reload sees them as zombies.
   */
  async reconcile(): Promise<number> {
    // Load first: summaries do not trigger lazy loading, so a cold start would read an
    // empty index and never clear zombie runs, which would fill the concurrency slots.
    await this.options.tasks.load()
    const now = this.options.now()
    let repaired = 0
    const candidates = this.options.tasks.summaries().filter(summary => summary.hasRunning)
    for (const summary of candidates) {
      const written = await this.options.tasks.mutate('execution-recorded', (ledger) => {
        const task = ledger.tasks.find(record => record.id === summary.id)
        if (task === undefined) return undefined
        let dirty = 0
        for (const execution of task.executions) {
          if (execution.outcome !== 'running') continue
          if (execution.hostInstanceId === this.options.hostInstanceId) continue
          execution.outcome = 'failed'
          execution.error = 'interrupted by host restart'
          execution.endedAt = now
          dirty += 1
        }
        if (dirty === 0) return undefined
        revertToTodo(task, now)
        // revertToTodo only bumps the timestamp while still in_progress; the execution
        // record already changed to failed here, so bump it unconditionally.
        task.updatedAt = now
        return [task]
      })
      repaired += written.changed.length > 0 ? 1 : 0
    }
    return repaired
  }

  /**
   * Write path for execution reports (the storage face of `castboard_execution_report`).
   *
   * Prefer the execution this session is currently running; a finished session still
   * holding the card may backfill its most recent successful execution. Bumping
   * `updatedAt` is required or the detail panel will not refetch.
   *
   * @returns the task and execution id attached; `undefined` when no owner is found.
   */
  async recordExecutionReport(
    sessionId: string,
    report: ExecutionReport,
  ): Promise<{ taskId: string; executionId: string } | undefined> {
    if (sessionId === '') return undefined
    const now = this.options.now()
    const found: { value?: { taskId: string; executionId: string } } = {}
    await this.options.tasks.mutate('execution-recorded', (ledger) => {
      for (const task of ledger.tasks) {
        if (task.trashedAt !== undefined) continue
        const execution = [...task.executions].reverse().find(entry =>
          entry.sessionId === sessionId && entry.outcome === 'running')
        if (execution === undefined) continue
        execution.report = report
        task.updatedAt = now
        task.updatedBy = { kind: 'agent', sessionId }
        found.value = { taskId: task.id, executionId: execution.id }
        return [task]
      }
      return undefined
    })
    if (found.value !== undefined) return found.value

    await this.options.tasks.mutate('execution-recorded', (ledger) => {
      for (const task of ledger.tasks) {
        if (task.trashedAt !== undefined || task.status === 'archived') continue
        const last = task.executions[task.executions.length - 1]
        if (last === undefined || last.sessionId !== sessionId) continue
        const owns = last.outcome === 'succeeded'
        const holds = task.claimedBy === sessionId
        if (!owns && !holds) continue
        last.report = report
        task.updatedAt = now
        task.updatedBy = { kind: 'agent', sessionId }
        found.value = { taskId: task.id, executionId: last.id }
        return [task]
      }
      return undefined
    })
    return found.value
  }
}
