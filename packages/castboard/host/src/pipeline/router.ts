/**
 * Pending-issue converter: hands issues that are not settled yet (`accepted` / `pending`) to one resident session,
 * which turns them into task cards.
 *
 * ## Single flight
 *
 * The resident session is serial: while one turn runs, the next can only queue. Queueing pushes concurrency
 * problems into the session, so exactly one issue is dispatched at a time -- if a turn is still running, this tick is skipped and the next issue is taken after settlement.
 *
 * ## One tick
 *
 * ```
 * tick()
 *  ├─ not lease owner / auto-routing off / a turn in flight / session-open backoff -> reschedule next tick
 *  ├─ load ledger; reset "stuck in routing with no task" orphans to pending
 *  ├─ session compacted -> replace it
 *  ├─ pick candidate: accepted first -> pending; within a group URGENCIES order -> createdAt ascending (skip backoff)
 *  ├─ urgency=direct and the wiring layer provided a direct entry -> convert without creating or waking a session
 *  ├─ dependency gate: every dependsOn must be success to continue (see findBlockingDependency)
 *  ├─ local markRouting + (cloud-originated only) remote issueRouting
 *  ├─ record routerSessionId on the issue details, lastIssueId in the index's router block
 *  ├─ prepare live material -> renderReferences (fall back to local ledger rendering on failure)
 *  ├─ session.run(routerInstruction(id), references)
 *  └─ settle: converted -> reset failure count; not converted -> back to pending with backoff (abandoned at the limit)
 * ```
 *
 * ## "Converted" criterion
 *
 * The issue details have a non-empty `assigneeTask`. The session only fills in data and calls the conversion tool,
 * and the tool writes both the task ledger and this field; the service trusts that fact and never parses what the model said.
 *
 * ## Session faults
 *
 * A failed resume, an empty `saved`, or two consecutive turn faults all drop the in-memory handle and rebuild it next
 * tick; after a real dispose the index's `sessionId` is cleared to an empty string, and a new session assembles static
 * guidance and per-turn material from scratch. Context compaction also replaces the session -- history has hit its cap, and reuse only gets more expensive.
 *
 * @module dsh-magica-castboard/host/pipeline/router
 */
import {
  MAX_DEPENDS_ON,
  type IssueRecord,
  type IssueSummary,
  type Urgency,
} from '../model.ts'
import type { IssueStore } from '../ledger/issue-store.ts'
import { castboardIssueContext } from '../context/issue-context.ts'
import { routerInstruction, routerReminder } from '../context/router-instruction.ts'
import {
  armDefaultRouterTimer as armDefaultTimer,
  blank,
  blockedComment,
  consoleRouterLog,
  disarmDefaultRouterTimer as disarmDefaultTimer,
  errorText,
  statusWeight,
  tooManyDependencies,
  unmetDependency,
  urgencyWeight,
  type DependencyProbe,
  type RouterLog,
} from './router-policy.ts'

export type { DependencyProbe, RouterLog } from './router-policy.ts'

/** Default polling interval (ms): the same cadence as shared-library delta sync. */
export const DEFAULT_ROUTER_INTERVAL_MS = 3_000

/** Default max attempts: stop auto-dispatch at the third failure and mark `abandoned`. */
export const DEFAULT_MAX_ATTEMPTS = 3

/** Backoff base after a failure: the n-th failure waits n x this value. */
const RETRY_STEP_MS = 60_000

/**
 * A normal turn may finish while its sub-agent is still running the conversion.
 * Retrying at the ordinary 60s backoff would inject a second follow-up before the
 * first sub-agent can call `castboard_issue_task`; give it a grace window first.
 */
const CONVERSION_GRACE_MS = 120_000

/** Consecutive "the turn itself faulted" rounds before the session is considered broken and rebuilt. */
const FAULT_LIMIT = 2

/** Retry interval after a failed session open: failures usually come from config, so no rebuild every 3 seconds. */
const OPEN_RETRY_MS = 30_000

/** Re-check interval after being blocked by a dependency (backoff, not a cache). */
const DEPENDENCY_HOLD_MS = 30_000

/** Safety cap when a tick skips blocked candidates; each skip also sets a cooldown. */
const MAX_CANDIDATES_PER_TICK = 10

export type RouterTurnResult = { ok: true } | { ok: false; error: string }

/**
 * Narrow interface to the resident session -- implemented by the wiring layer with the host session facade.
 *
 * Only the four things this service actually uses: id, whether resume succeeded, run one turn, dispose.
 */
export interface RouterSessionFace {
  /** Session id (minted by the host on creation, possibly different from the one passed in). */
  readonly id: string
  readonly resumed: boolean
  /**
   * Run one turn: inject `references` as this turn's material, then send the instruction and await settlement.
   *
   * @param instruction - This turn's user instruction (contains this issueId).
   * @param references - The issue's `<castboard_issue_context>` text.
   */
  run(instruction: string, references: string): Promise<RouterTurnResult>
  dispose(): Promise<void>
}

export interface RouterTimers {
  set: (run: () => void | Promise<void>, delayMs: number) => unknown
  clear: (handle: unknown) => void
}

export interface IssueRouterDeps {
  readonly issues: IssueStore
  /**
   * Open or resume the resident session.
   *
   * @param sessionId - Session id recorded in the index; `undefined` = never created.
   * @param onCompacted - Fired when this session compacts its context (the service swaps in a new session next tick).
   */
  readonly openSession: (sessionId: string | undefined, onCompacted?: () => void) => Promise<RouterSessionFace>
  /** Advance the remote side to `routing` (called only for cloud-originated issues). */
  readonly issueRouting?: (issueIds: readonly string[]) => Promise<void>
  /**
   * Remote abandon: after the attempt limit is reached without conversion, this issue is no longer auto-dispatched.
   *
   * The reason is recorded only locally in `routeError`; that remote entry point changes status only and accepts no meta.
   */
  readonly issueAbandoned?: (issueId: string, reason: string) => Promise<void>
  readonly isOwner?: () => boolean
  /**
   * Auto-routing switch (board setting `autoRoute`, read live by the wiring layer).
   *
   * Returning `false` skips dispatch for this tick and leaves issues queued for a human -- same as "no candidate",
   * except it logs a pause once (only when the switch changes, not every tick). Omitted = always on.
   */
  readonly enabled?: () => boolean
  /**
   * Direct path (`urgency: 'direct'`): skip planning and turn issue fields into a task directly.
   *
   * Omitted = direct does not apply, and these issues go through normal planning.
   */
  readonly directRoute?: (issueId: string) => Promise<{ readonly kind: string }>
  /**
   * Write "why it is stuck on dependencies" into an issue comment (optional).
   *
   * Called once per change of blocking reason, never every tick. Omitted = log only.
   */
  readonly commentBlocked?: (issueId: string, body: string) => Promise<void>
  /**
   * Look up the current state of a batch of dependency issues (for the dependency gate).
   *
   * The wiring layer queries the shared library directly by issueId: another owner's issue returns 404, so "not found"
   * must be expressed as `{ found: false }` and must not throw. Omitted = no dependency gate (offline / tests).
   */
  readonly dependsOnStatuses?: (issueIds: readonly string[]) => Promise<readonly DependencyProbe[]>
  /**
   * Synchronize the issue target's two roles before claim (assigner/input ready for
   * execution, assignee/output cached for viewing). Omitted = no cloud attachment sync.
   */
  readonly syncAttachments?: (issueId: string) => Promise<void>
  /**
   * Render this issue's `<castboard_issue_context>` text.
   *
   * A separate dependency because live material must be prepared before dispatch (download input artifacts, query
   * online comments, refresh the project catalog) -- that is async I/O and network and does not belong in this
   * service's decision logic. Omitted = render from local ledger fields only.
   */
  readonly renderReferences?: (issue: IssueRecord) => Promise<string>
  readonly now?: () => number
  readonly intervalMs?: number
  /** Max attempts (default {@link DEFAULT_MAX_ATTEMPTS}). */
  readonly maxAttempts?: number
  readonly timers?: RouterTimers
  readonly log?: RouterLog
  /** Hash of the current router guide; a different persisted hash forces a new session. */
  readonly guideVersion?: string
}

/**
 * Resident router: one timer + one in-memory session handle.
 */
export class IssueRouterService {
  private closed = false
  private running = false
  private turnInFlight = false
  private timerHandle: unknown
  /** In-memory session (lazily opened; set to undefined when broken and rebuilt next tick). */
  private liveSession: RouterSessionFace | undefined
  /** Consecutive turn-fault count (rebuild the session at the threshold). */
  private consecutiveFaults = 0
  /** Failure backoff: issue id -> time it may be retried (in memory; cleared on restart, which is acceptable). */
  private readonly retryAfter = new Map<string, number>()
  /**
   * Issue ids whose full routing context was successfully delivered to a session.
   *
   * Only a retry on the same session may drop the references and wake with the
   * issue-id reminder. A newly opened session (including after a warm-up failure)
   * must get the full context again.
   */
  private readonly deliveredSessions = new Map<string, string>()
  /** Backoff deadline after a failed session open (avoids a rebuild every 3 seconds flooding the log). */
  private openRetryAfter = 0
  /** Last tick's status signature -- log only on change, avoiding a line every 3 seconds. */
  private lastTickSignature = ''
  /** Whether auto-routing is currently off (only to log the switch once). */
  private pausedLogged = false
  /** Whether the current session compacted (replace it next tick). */
  private sessionCompacted = false
  /**
   * Last blocking reason per issue -- log / comment only when it changes.
   *
   * Blocked candidates stay in the pool (only backed off), so without this table the same comment would be poured
   * into the issue every 30 seconds. Cleared when unblocked, so a later block can be explained again.
   */
  private readonly blockedReasons = new Map<string, string>()
  private readonly options: IssueRouterDeps
  private readonly logRouter: RouterLog

  constructor(options: IssueRouterDeps) {
    this.options = options
    this.logRouter = options.log ?? consoleRouterLog
  }

  private get intervalMs(): number {
    const value = this.options.intervalMs
    return value !== undefined && Number.isFinite(value) && value > 0 ? value : DEFAULT_ROUTER_INTERVAL_MS
  }

  private get maxAttempts(): number {
    const value = this.options.maxAttempts
    return value !== undefined && Number.isFinite(value) && value >= 1 ? Math.floor(value) : DEFAULT_MAX_ATTEMPTS
  }

  start(): void {
    if (this.closed || this.running) return
    this.running = true
    this.scheduleTimer(0)
  }

  /** Stop the timer and release the session (an in-flight turn finishes on its own). */
  dispose(): void {
    this.closed = true
    this.cancelTimer()
    const live = this.liveSession
    this.liveSession = undefined
    if (live !== undefined) void live.dispose().catch(() => { /* best effort */ })
  }

  async tick(): Promise<void> {
    if (this.closed) return
    if (!this.isOwnerEligible()) {
      this.scheduleTimer(this.intervalMs)
      return
    }
    // Auto-routing is off: dispatch nothing this tick. Issues stay queued and continue on the next tick after it is re-enabled.
    if (!this.isAutoRouteEnabled()) {
      this.notePaused()
      this.scheduleTimer(this.intervalMs)
      return
    }
    this.noteResumed()
    if (this.turnInFlight) {
      this.scheduleTimer(this.intervalMs)
      return
    }
    // Back off while session opens keep failing; otherwise a rebuild every 3 seconds floods the log with no benefit.
    if (this.currentTime() < this.openRetryAfter) {
      this.scheduleTimer(this.intervalMs)
      return
    }
    this.cancelTimer()
    this.turnInFlight = true
    try {
      await this.runRouterTick()
    } catch (error) {
      this.logRouter('warn', 'router-tick-failed', errorText(error))
    } finally {
      this.turnInFlight = false
      this.scheduleTimer(this.intervalMs)
    }
  }

  private async runRouterTick(): Promise<void> {
    await this.options.issues.load()
    await this.healStrandedIssues()
    this.reportTickSnapshot()
    // The session compacted -> swap in a new one.
    await this.replaceCompactedRouterSession()
    const next = this.pickNextCandidate()
    if (next === undefined) return
    // A dependency-blocked candidate gets a cooldown; try the next eligible candidate
    // in the same tick instead of starving the whole queue behind it.
    for (let attempt = 0; attempt < MAX_CANDIDATES_PER_TICK; attempt += 1) {
      const candidate = attempt === 0 ? next : this.pickNextCandidate()
      if (candidate === undefined) return
      if (await this.dispatchCandidate(candidate) === 'dispatched') return
    }
  }

  private async dispatchCandidate(candidate: IssueSummary): Promise<'dispatched' | 'blocked'> {
    // Dependency gate before both paths: a blocked issue must never hold the head of
    // the queue, and direct cards must not bypass the same rule.
    const blocked = await this.findBlockingDependency(candidate.id)
    if (blocked !== undefined) {
      await this.holdBlockedIssue(candidate.id, blocked)
      return 'blocked'
    }

    // Claim means "this issue's local material is about to be used": synchronize
    // both directions once, so state/claim/card never download the same file twice.
    await this.options.syncAttachments?.(candidate.id).catch((error: unknown) => {
      this.logRouter('warn', 'router-attachments-sync-failed', `${candidate.id}: ${errorText(error)}`)
    })

    // Direct runs after the dependency gate and before the session: it needs no
    // planning session, but it still needs the same live material (input artifacts,
    // online comments, workspace catalog) as the normal path.
    const direct = this.options.directRoute
    if (candidate.status !== 'routing' && candidate.urgency === 'direct' && direct !== undefined) {
      const issue = await this.options.issues.get(candidate.id)
      if (issue !== undefined) await this.renderIssueReferences(issue)
      const outcome = await direct(candidate.id)
      this.logRouter('info', 'router-direct', `${candidate.id}: ${outcome.kind}`)
      const reason = 'reason' in outcome && typeof outcome.reason === 'string' ? outcome.reason : ''
      if (outcome.kind === 'skipped' && reason.startsWith('dependencies not satisfied')) {
        await this.holdBlockedIssue(candidate.id, reason)
        return 'blocked'
      }
      return 'dispatched'
    }
    const session = await this.acquireSession()
    if (session === undefined) return 'dispatched'
    await this.dispatchWithLiveSession(candidate, session)
    return 'dispatched'
  }

  private async dispatchWithLiveSession(candidate: IssueSummary, session: RouterSessionFace): Promise<void> {
    const issueId = candidate.id
    const retry = candidate.status === 'routing'
    // Cloud first: a failed cloud write leaves the local issue pending and the next tick
    // retries it; never mark routing only locally.
    if (!retry) await this.announceRoutingStart(issueId)
    const marked = retry
      ? await this.options.issues.get(issueId)
      : await this.options.issues.markRouting(issueId)
    if (marked === undefined || (!retry && marked.status !== 'routing')) {
      this.logRouter('warn', 'router-mark-skipped', `issue ${issueId} 状态已变（可能是人手动改的），跳过这一条`)
      return
    }
    await this.options.issues.update(issueId, draft => {
      draft.routerSessionId = session.id
      draft.routeNextTryAt = undefined
    })
    await this.options.issues.saveRouter({ sessionId: session.id, lastIssueId: issueId, failures: 0 })
    this.logRouter('info', 'router-dispatch', `${issueId}（${marked.status}/${marked.urgency}）→ session ${session.id}`)

    const retryWake = this.deliveredSessions.get(issueId) === session.id
    const references = retryWake ? '' : await this.renderIssueReferences(marked)
    const turn = await this.runRouterTurn(
      session,
      marked.id,
      references,
      retryWake ? routerReminder(marked.id) : routerInstruction(marked.id),
    )
    if (turn.injected) this.deliveredSessions.set(issueId, session.id)
    await this.settleRouterTurn(issueId, turn.outcome, turn.injected)
  }

  private async announceRoutingStart(issueId: string): Promise<void> {
    const routing = this.options.issueRouting
    if (routing === undefined) throw new Error('共享库不可用：不能把 issue 标记为 routing')
    await routing([issueId])
  }

  /**
   * Run this turn. A throw from `run()` must also fold into a failed outcome -- if it bubbled to the tick's catch,
   * settlement would be skipped and the issue would stay in routing forever (routing is not in the candidate pool).
   */
  private async runRouterTurn(
    session: RouterSessionFace,
    issueId: string,
    references: string,
    instruction = routerInstruction(issueId),
  ): Promise<{ outcome: RouterTurnResult; injected: boolean }> {
    try {
      const outcome = await session.run(instruction, references)
      return { outcome, injected: true }
    } catch (error) {
      return { outcome: { ok: false, error: `会话这一轮直接抛错：${errorText(error)}` }, injected: false }
    }
  }

  /**
   * Replace the session after context compaction.
   *
   * Do not rotate by turn count / time (that would interrupt long work): rotate only after real compaction -- at that
   * point history is at its cap, reuse only gets more expensive, and the host heap does not shrink on compaction.
   * Progress lives in the ledger, so swapping loses no state.
   */
  private async replaceCompactedRouterSession(): Promise<void> {
    if (!this.sessionCompacted || this.liveSession === undefined) return
    this.sessionCompacted = false
    await this.dropRouterSession('会话发生了上下文压缩，换一个新会话（历史已撑满，堆不会自己降）')
  }

  /**
   * Self-heal: reset orphan issues "stuck in routing without assigneeTask" back to `pending`.
   *
   * Such records are left by a dispatch that did not finish (process killed, session cannot open, turn threw) --
   * they are not in the candidate pool (routing is not a candidate) and never return to pending by themselves, so
   * they would stay stuck forever. Scanning summaries every tick is cheap.
   *
   * Runtime issues are excluded: `RuntimeCommandWorker` owns their `routing` state until it settles.
   */
  private async healStrandedIssues(): Promise<void> {
    const stranded = this.options.issues.summaries().flatMap(row =>
      row.status === 'routing'
      && row.urgency !== 'runtime'
      && blank(row.assigneeTask)
      && row.routeNextTryAt === undefined
        ? [row.id]
        : [])
    for (const id of stranded) {
      await this.options.issues.update(id, draft => {
        draft.status = 'pending'
        draft.routeNextTryAt = undefined
      })
      this.logRouter('warn', 'router-recovered-orphan', `${id} 停在 routing 但没有任务，已复位为 pending 重新排队`)
    }
  }

  /**
   * Log one "what this tick sees" diagnostic line -- only when the status distribution changes, to avoid spam.
   *
   * When debugging "why did planning not start", this line pinpoints it: no candidate, blocked by backoff, or the
   * session cannot open at all (the latter also logs router-session-failed).
   */
  private reportTickSnapshot(): void {
    const tally = new Map<string, number>()
    for (const row of this.options.issues.summaries()) {
      tally.set(row.status, (tally.get(row.status) ?? 0) + 1)
    }
    const waiting = [...this.retryAfter.values()].filter(until => until > this.currentTime()).length
    const distribution = [...tally.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([status, count]) => `${status}=${String(count)}`)
      .join(' ')
    const snapshot = `${distribution}|waiting=${String(waiting)}`
    if (snapshot === this.lastTickSignature) return
    this.lastTickSignature = snapshot
    this.logRouter('info', 'router-state', `${snapshot || '（空台账）'}；候选=${this.summarizeCandidates(tally)}`)
  }

  private summarizeCandidates(counts: Map<string, number>): string {
    const accepted = counts.get('accepted') ?? 0
    const pending = counts.get('pending') ?? 0
    if (accepted === 0 && pending === 0) return '无（没有 accepted/pending 的 issue）'
    return `accepted=${String(accepted)} pending=${String(pending)}`
  }


  /**
   * Next issue to convert: `accepted` before `pending`, then urgency -> createdAt ascending within a group;
   * candidates in backoff are skipped.
   */
  private pickNextCandidate(): IssueSummary | undefined {
    const at = this.currentTime()
    const eligible = this.options.issues.summaries().filter(row => this.isRoutableNow(row, at))
    if (eligible.length === 0) return undefined
    eligible.sort((left, right) => statusWeight(left.status) - statusWeight(right.status)
      || urgencyWeight(left.urgency) - urgencyWeight(right.urgency)
      || left.createdAt - right.createdAt)
    return eligible[0]
  }

  private isRoutableNow(row: IssueSummary, at: number): boolean {
    // Runtime issues are executed by RuntimeCommandWorker, never planned into a card.
    if (row.urgency === 'runtime') return false
    if (row.status === 'routing') {
      return blank(row.assigneeTask) && (row.routeNextTryAt ?? 0) <= at
    }
    if (row.status !== 'accepted' && row.status !== 'pending') return false
    const until = this.retryAfter.get(row.id)
    return until === undefined || until <= at
  }


  /**
   * Dependency check before planning: every issue in `dependsOn` must be `success`.
   *
   * The order itself is semantics:
   *
   * 1. no dependency probe configured -> no gate (offline / tests);
   * 2. this issue has no dependencies -> pass immediately, not a single request (the vast majority);
   * 3. dependency count over the limit -> block + warn (the count is static, cannot self-heal, only a manual fix);
   * 4. query once -- one entry into the flow queries once, never repeatedly on a hot path;
   * 5. dependency not found -> ignore (not reported / cleaned up / another owner's 404), must not block forever;
   * 6. found but not `success` -> block, returning a human-readable reason.
   *
   * This method caches nothing; backoff controls re-query frequency: once dependencies finish, it naturally passes.
   *
   * @param issueId - This tick's candidate.
   * @returns Blocking reason; `undefined` = pass.
   */
  private async findBlockingDependency(issueId: string): Promise<string | undefined> {
    const probe = this.options.dependsOnStatuses
    if (probe === undefined) return undefined
    const dependsOn = (await this.options.issues.get(issueId))?.dependsOn ?? []
    if (dependsOn.length === 0) {
      this.blockedReasons.delete(issueId)
      return undefined
    }
    if (dependsOn.length > MAX_DEPENDS_ON) return tooManyDependencies(dependsOn.length)

    let probes: readonly DependencyProbe[]
    try {
      probes = await probe(dependsOn)
    } catch (error) {
      // If the probe fails, pass: the dependency gate is extra protection, and an infrastructure failure must not stall the whole queue forever.
      this.logRouter('warn', 'router-depends-on-probe-failed',
        `${issueId}: 查依赖状态失败，本轮按无阻塞处理（${errorText(error)}）`)
      return undefined
    }
    const unmet = unmetDependency(probes)
    if (unmet === undefined) {
      this.blockedReasons.delete(issueId)
      return undefined
    }
    return unmet
  }

  /**
   * Record one "blocked by dependency": write backoff + log, and comment on the issue when the reason changes.
   *
   * Three rules:
   *
   * - Do not change issue status (`status` / `routeAttempts` untouched) -- this is not failure, just not this issue's
   *   turn yet; changing status would misreport "dependencies unfinished" as "execution failed";
   * - Write backoff, otherwise a blocked candidate is re-judged every 3 seconds;
   * - Comment only when the reason changes, no spam.
   */
  private async holdBlockedIssue(issueId: string, reason: string): Promise<void> {
    this.retryAfter.set(issueId, this.currentTime() + DEPENDENCY_HOLD_MS)
    if (this.blockedReasons.get(issueId) === reason) return
    this.blockedReasons.set(issueId, reason)
    this.logRouter('warn', 'router-depends-on-blocked',
      `${issueId} 停在 ${this.currentStatusLabel(issueId)}，依赖未满足不进入规划：${reason}`)
    const comment = this.options.commentBlocked
    if (comment === undefined) return
    await comment(issueId, blockedComment(reason))
      .catch((error: unknown) => {
        this.logRouter('warn', 'router-depends-on-comment-failed', `${issueId}: ${errorText(error)}`)
      })
  }

  private currentStatusLabel(issueId: string): string {
    return this.options.issues.summaries().find(row => row.id === issueId)?.status ?? '未知状态'
  }


  /**
   * Render this issue's references -- prefer the wiring layer's live-material entry, falling back to local
   * ledger rendering on failure.
   *
   * The fallback matters: references are only material for the model, and their absence must not prevent dispatch.
   */
  private async renderIssueReferences(issue: IssueRecord): Promise<string> {
    const render = this.options.renderReferences
    if (render === undefined) return castboardIssueContext(issue)
    let text: string
    try {
      text = await render(issue)
    } catch (error) {
      this.logRouter('warn', 'router-references-fallback',
        `${issue.id}: 现场材料准备失败，退回台账字段渲染（${errorText(error)}）`)
      return castboardIssueContext(issue)
    }
    return text
  }


  private async acquireSession(): Promise<RouterSessionFace | undefined> {
    if (this.liveSession !== undefined) return this.liveSession
    const saved = this.savedSessionId()
    const guideVersion = this.options.guideVersion
    const storedGuideVersion = this.options.issues.router().guideVersion
    const guideChanged = guideVersion !== undefined
      && saved !== undefined
      && storedGuideVersion !== guideVersion
    if (guideChanged) {
      this.logRouter('info', 'router-session-guide-changed',
        `${storedGuideVersion} → ${guideVersion}；router 指导已变更，改用新会话`)
      await this.options.issues.saveRouter({ sessionId: '' }).catch(() => { /* best-effort */ })
    }
    try {
      const opened = await this.openRouterSession(guideChanged ? undefined : saved)
      this.liveSession = opened
      this.consecutiveFaults = 0
      this.sessionCompacted = false
      if (guideVersion !== undefined && this.options.issues.router().guideVersion !== guideVersion) {
        await this.options.issues.saveRouter({ guideVersion }).catch(() => { /* best-effort */ })
      }
      this.logRouter('info', 'router-session', `${opened.id}（${opened.resumed ? '续跑' : '新建'}）`)
      return opened
    } catch (error) {
      const reason = errorText(error)
      const live = (error as { code?: unknown }).code === 'SESSION_LIVE'
        || /SESSION_LIVE|still live/i.test(reason)
      this.logRouter('warn', 'router-session-failed', reason)
      // A live session cannot be taken over by this process: drop the saved id
      // and create a fresh one. Retry immediately on the next tick; other open
      // failures usually come from config, so back off.
      if (!live) this.openRetryAfter = this.currentTime() + OPEN_RETRY_MS
      if (saved !== undefined) {
        await this.options.issues.saveRouter({ sessionId: '' }).catch(() => { /* best-effort */ })
      }
      return undefined
    }
  }

  private savedSessionId(): string | undefined {
    const stored = this.options.issues.router().sessionId
    return stored === undefined || stored === '' ? undefined : stored
  }

  private async openRouterSession(saved: string | undefined): Promise<RouterSessionFace> {
    const opened = await this.options.openSession(saved, () => this.handleCompaction())
    // Resume did not succeed (session ledger gone): write the new id back so the next tick does not retry the original id.
    if (saved !== undefined && !opened.resumed) {
      this.logRouter('warn', 'router-session-replaced', `索引里的会话 ${saved} 已不可续跑，改用新会话 ${opened.id}`)
      await this.options.issues.saveRouter({ sessionId: opened.id })
    } else if (saved === undefined) {
      await this.options.issues.saveRouter({ sessionId: opened.id, createdAt: this.currentTime() })
    }
    return opened
  }

  /** Compaction landed -> mark it; swap sessions next tick (do not interrupt the running turn). */
  private handleCompaction(): void {
    if (this.sessionCompacted) return
    this.sessionCompacted = true
    this.logRouter('info', 'router-session-compacted',
      '当前会话发生了上下文压缩，下一拍换一个新会话（历史已撑满，堆不会自己降）')
  }

  /**
   * Drop the current session (rebuild next tick).
   *
   * It must really be disposed, not just dereferenced: the agent (tool table + prompt + full history) hangs off the
   * handle, and dropping the reference only leaves unmanaged garbage while the heap still grows. After dispose, the
   * index's `sessionId` is cleared and the next tick takes the create branch, assembling guidance and references from scratch.
   */
  private async dropRouterSession(reason: string): Promise<void> {
    const stale = this.liveSession
    this.liveSession = undefined
    this.consecutiveFaults = 0
    this.sessionCompacted = false
    this.logRouter('warn', 'router-session-dropped', `${reason}；下一拍新建会话，静态指导与每轮材料从头组装`)
    if (stale !== undefined) {
      for (const [issueId, sessionId] of this.deliveredSessions) {
        if (sessionId === stale.id) this.deliveredSessions.delete(issueId)
      }
      await stale.dispose().catch(() => { /* best-effort */ })
    }
    await this.options.issues.saveRouter({ sessionId: '' }).catch(() => { /* best-effort */ })
  }


  /**
   * Settle this issue after one turn.
   *
   * - Converted (`assigneeTask` present) -> reset the failure count, nothing to write back (the tool already did);
   * - Not converted -> record a failure, return to `pending` with backoff; at the limit mark `abandoned` + remote finalize.
   */
  private async settleRouterTurn(issueId: string, outcome: RouterTurnResult, injected: boolean): Promise<void> {
    const issue = await this.options.issues.get(issueId)
    if (issue === undefined) return
    if (this.isConverted(issue, outcome)) {
      await this.options.issues.saveRouter({ failures: 0 }).catch(() => { /* best-effort */ })
      return
    }
    const reason = this.describeFailure(outcome)
    // The context never reached the session (warm-up failed, no agent handle, send threw).
    // This is an infrastructure failure, not an issue failure: dispose the broken session,
    // give the issue a clean full-context retry on a brand-new session.
    if (!injected) {
      await this.dropRouterSession('router 上下文没有成功注入（warm-up / agent handle 失败），重建会话')
      await this.options.issues.update(issueId, draft => {
        draft.status = 'pending'
        draft.routeAttempts = 0
        draft.routeNextTryAt = undefined
        draft.routeError = reason
      })
      return
    }
    // A blocked turn is what an archived session returns on every resume. Drop it
    // immediately so the next tick opens a fresh, visible router session.
    if (!outcome.ok && outcome.error.includes('blocked')) {
      await this.dropRouterSession('router 会话被归档或 blocked，无法继续接管；下一拍新建会话')
      // This is not an issue failure: no attempt was made. Put it straight back in
      // the queue so the next tick uses a fresh, visible router session.
      await this.options.issues.update(issueId, draft => {
        draft.status = 'pending'
        draft.routeNextTryAt = undefined
        draft.routeError = reason
      })
      return
    }
    await this.updateSessionHealth(outcome, reason)
    // A normal turn that spawned a conversion sub-agent has not failed yet.
    // Wait for that sub-agent before re-dispatching the issue.
    await this.recordRouterFailure(issueId, issue, reason, outcome.ok ? CONVERSION_GRACE_MS : undefined, outcome.ok)
  }

  /**
   * Whether the turn produced a task card.
   *
   * The only judge is `assigneeTask`: a turn that called the convert tool and then ended
   * with max-tokens / error / aborted is still converted. Requiring `outcome.ok` used to
   * write such an issue back to `pending`, where re-dispatch fails (the convert tool wants
   * accepted/routing) and the finalizer skips it — leaving a running card whose issue says
   * abandoned.
   */
  private isConverted(issue: IssueRecord, _outcome: RouterTurnResult): boolean {
    return !blank(issue.assigneeTask)
  }

  private describeFailure(outcome: RouterTurnResult): string {
    return outcome.ok
      ? '这一轮结束了，但没有调用 castboard_issue（capability="convert"）（或调用被拒）——issue 还没转成 task'
      : outcome.error
  }

  /**
   * Maintain the "consecutive turn faults" count: reset on a normal finish; at the threshold declare the session broken and rebuild.
   */
  private async updateSessionHealth(outcome: RouterTurnResult, reason: string): Promise<void> {
    if (outcome.ok) {
      this.consecutiveFaults = 0
      return
    }
    this.consecutiveFaults += 1
    if (this.consecutiveFaults < FAULT_LIMIT) return
    await this.dropRouterSession(`连续 ${String(this.consecutiveFaults)} 轮 turn 异常，重建会话（最近一次：${reason}）`)
  }

  /**
   * Record one failure: below the limit, return to `pending` + backoff; at the limit mark `abandoned` and write back remotely.
   *
   * The limit marks `abandoned` rather than `failed`: this service never actually executed the issue, so "execution failed"
   * is inaccurate; `abandoned` means "we will not auto-process this one anymore".
   */
  private async recordRouterFailure(issueId: string, issue: IssueRecord, reason: string, delayMs?: number, keepRouting = false): Promise<void> {
    const attempt = (issue.routeAttempts ?? 0) + 1
    const gaveUp = attempt >= this.maxAttempts
    const retryAt = this.currentTime() + (delayMs ?? RETRY_STEP_MS * attempt)
    // Local state first. The remote abandon used to run before this write, so a shared library
    // that rejected (or a missing face that threw) left the issue in `routing` with no backoff:
    // the next tick re-planned it immediately, spending a full router turn on every pass.
    await this.options.issues.update(issueId, draft => {
      draft.routeAttempts = attempt
      draft.routeError = reason
      draft.routeNextTryAt = gaveUp ? undefined : retryAt
      // A normal no-task turn still owns the routing slot; only a real turn error
      // returns the issue to the pending queue.
      draft.status = gaveUp ? 'abandoned' : (keepRouting ? 'routing' : 'pending')
    })
    if (!gaveUp) this.retryAfter.set(issueId, retryAt)
    if (gaveUp) {
      // Best-effort: the issue is abandoned here regardless. A cloud that cannot record it is
      // reported, not allowed to undo the decision.
      await this.abandonIssueRemotely(issueId, attempt, reason).catch((error: unknown) => {
        this.logRouter('warn', 'router-abandon-remote-failed', `${issueId}: ${errorText(error)}`)
      })
    }
    this.logRouter('warn', gaveUp ? 'router-give-up' : 'router-retry',
      `${issueId} 第 ${String(attempt)}/${String(this.maxAttempts)} 次失败：${reason}`)
    await this.options.issues.saveRouter({ failures: this.consecutiveFaults, lastError: reason }).catch(() => { /* best-effort */ })
  }

  private async abandonIssueRemotely(
    issueId: string,
    attempt: number,
    reason: string,
  ): Promise<void> {
    const abandon = this.options.issueAbandoned
    if (abandon === undefined) throw new Error('共享库不可用：不能放弃 issue')
    await abandon(issueId, `router 连续 ${String(attempt)} 次未能把这条 issue 转成 task：${reason}`)
  }


  /** Lease-owner gate: `isOwner` may throw (failed lease-file read); fold that to false. */
  private isOwnerEligible(): boolean {
    const gate = this.options.isOwner
    if (gate === undefined) return true
    try {
      return gate() !== false
    } catch {
      return false
    }
  }

  /** Auto-routing gate: `enabled` may throw (settings read failure); fold that to "on" -- a settings error must not stop work. */
  private isAutoRouteEnabled(): boolean {
    const gate = this.options.enabled
    if (gate === undefined) return true
    try {
      return gate() !== false
    } catch {
      return true
    }
  }

  private notePaused(): void {
    if (this.pausedLogged) return
    this.pausedLogged = true
    this.logRouter('info', 'router-paused', '自动规划已关闭（看板设置 autoRoute=false），这一拍不派活；队列保持不变')
  }

  private noteResumed(): void {
    if (!this.pausedLogged) return
    this.pausedLogged = false
    this.logRouter('info', 'router-resumed', '自动规划已打开，继续按队列派活')
  }

  private currentTime(): number {
    const clock = this.options.now
    return clock === undefined ? Date.now() : clock()
  }

  private scheduleTimer(delayMs: number): void {
    if (this.closed) return
    this.cancelTimer()
    const set = this.options.timers?.set ?? armDefaultTimer
    this.timerHandle = set(() => this.tick(), delayMs)
  }

  private cancelTimer(): void {
    if (this.timerHandle === undefined) return
    const clear = this.options.timers?.clear ?? disarmDefaultTimer
    clear(this.timerHandle)
    this.timerHandle = undefined
  }
}
