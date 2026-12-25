/**
 * Project portrait service — writes one portrait per workspace, serially.
 *
 * A batch runs only at **local 3:00 and 13:00** (`PORTRAIT_RUN_HOURS`). Loading the plugin never
 * backfills a run, not even when the ledger is missing: that would dispatch work the moment a fresh
 * machine starts, which users do not expect. A right-now run comes from the settings button
 * ({@link refreshAll}).
 *
 * Writing a portrait is minutes of heavy work sharing **one** long-lived session, so ticks are
 * single-flight — concurrency would only queue the agent behind itself and burn libuv slots.
 *
 * @module dsh-magica-castboard/host/portrait/service
 */
import type { PortraitTarget } from '../context/portrait-context.ts'
import {
  PORTRAIT_ATTEMPT_CAP,
  portraitConsoleLogger,
  type PortraitWorkspaceRecord,
  type PortraitLogger,
  type PortraitLedgerStore,
} from './store.ts'
import {
  preparePortraitTarget,
  runPortraitTurn,
  type PortraitRoundDeps,
  type PortraitSessionFace,
  type PortraitTurnOutcome,
} from './runner.ts'

/** Fixed trigger hours (**local time**, 24-hour clock): 3:00 AM and 1:00 PM. */
export const PORTRAIT_RUN_HOURS: readonly number[] = [3, 13]

/** Stop even if candidates keep appearing; guards against a pathological loop. */
export const MAX_BATCH_STEPS = 200

/** The n-th failure waits n × this. */
export const RETRY_BACKOFF_MS = 120_000

/** Consecutive thrown turns that mean the session is broken. */
export const SESSION_FAULTS_TO_REBUILD = 2

/** Retry interval after failing to create a session. */
export const SESSION_RETRY_BACKOFF_MS = 30_000

/** Startup catch-up waits this long between workspace-registry probes. */
const STARTUP_REGISTRY_RETRY_MS = 10_000

/** Give the host about five minutes to populate the workspace registry. */
const STARTUP_REGISTRY_ATTEMPTS = 30

/**
 * Next trigger strictly after `now`, in local time. Built with `new Date(y, m, d, h)` because 3:00
 * and 13:00 are points in a human day and must follow the machine timezone.
 */
export function nextPortraitRunAt(now: number): number {
  const base = new Date(now)
  for (let dayOffset = 0; dayOffset <= 1; dayOffset += 1) {
    for (const hour of PORTRAIT_RUN_HOURS) {
      const at = new Date(base.getFullYear(), base.getMonth(), base.getDate() + dayOffset, hour, 0, 0, 0).getTime()
      if (at > now) return at
    }
  }
  // Never reached: the loops always return. Here only to satisfy the type.
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, PORTRAIT_RUN_HOURS[0] ?? 3, 0, 0, 0).getTime()
}

export interface PortraitWorkspace {
  readonly id: string
  readonly path: string
  readonly title: string
}

export interface PortraitDeps {
  readonly entries: PortraitLedgerStore
  readonly now?: () => number
  readonly batchOf: (epochMs: number) => string
  /** Already filtered by the caller: no C drive, top-level drives, the workbench itself, or container dirs. */
  readonly listWorkspaces: () => ReadonlyArray<PortraitWorkspace>
  /** `sessionId` is the stored one; `undefined` means no session has been created yet. */
  readonly openSession: (sessionId: string | undefined, onCompacted?: () => void) => Promise<PortraitSessionFace>
  /** Only the lease holder dispatches work and writes the ledger. */
  readonly isOwner?: () => boolean
  readonly portraitWritten: (workspaceId: string) => Promise<boolean>
  readonly outputFileFor: (workspaceId: string) => string
  readonly indexFile: string
  /**
   * Best-effort: a failure is logged and the local state stays `done` — the portrait is already on
   * disk, so a network problem must not send it back to `pending`.
   */
  readonly publishPortrait?: (target: PortraitTarget) => Promise<void>
  readonly publishIndex?: () => Promise<void>
  readonly setTimer?: (run: () => void | Promise<void>, ms: number) => unknown
  readonly clearTimer?: (handle: unknown) => void
  readonly log?: PortraitLogger
}

/** One timer plus one session handle. */
export class PortraitService {
  private timerHandle: unknown
  private closed = false
  private running = false
  // Single-flight: at most one dispatched job at a time.
  private turnInFlight = false
  // A batch is running; the timer and the settings button can collide.
  private batchActive = false
  private liveSession: PortraitSessionFace | undefined
  private sessionFaultCount = 0
  // The context is full; the heap will not shrink by itself, so the session gets replaced.
  private sessionCompacted = false
  // In-memory only; `attempts` in the ledger is what survives a restart.
  private readonly retryAfter = new Map<string, number>()
  private openBackoffAfter = 0
  private lastLedgerSignature = ''
  private readonly logPortrait: PortraitLogger
  private readonly options: PortraitDeps

  constructor(options: PortraitDeps) {
    this.options = options
    this.logPortrait = options.log ?? portraitConsoleLogger
  }

  start(options: { runOnStart?: boolean } = {}): void {
    if (this.closed || this.running) return
    this.running = true
    // Arm only by default: every tick loads the ledger itself, so nothing happens at plugin load.
    // Unfinished `in_progress` entries, or the board setting, opt into one immediate batch.
    this.scheduleNextRun()
    void this.recoverAndRunStartup(options.runOnStart === true)
  }

  private async recoverAndRunStartup(runOnStart: boolean): Promise<void> {
    let recovered = 0
    try {
      recovered = await this.options.entries.recoverInProgress()
    } catch (error) {
      this.logPortrait('warn', 'portrait-in-progress-recover-failed', errorText(error))
    }
    if (!runOnStart && recovered === 0) return
    this.logPortrait('info', 'portrait-startup-catchup',
      recovered > 0
        ? `启动恢复：${String(recovered)} 个中断项目已回到队列，等待 workspace 注册表后继续`
        : '启动补跑：等待 workspace 注册表就绪后检查待写肖像')
    try {
      await this.startupCatchup()
    } catch (error) {
      this.logPortrait('warn', 'portrait-startup-catchup-failed', errorText(error))
    }
  }

  /**
   * Startup catch-up must not run before the host has populated its workspace registry:
   * an empty list would make `sync` mark every known project as gone. Wait briefly for
   * the registry, then run the normal batch; a genuinely empty registry just means
   * nothing to do.
   */
  private async startupCatchup(): Promise<void> {
    for (let attempt = 0; attempt < STARTUP_REGISTRY_ATTEMPTS; attempt += 1) {
      if (this.closed) return
      if (this.options.listWorkspaces().length > 0) {
        await this.runBatch('startup')
        return
      }
      await delay(STARTUP_REGISTRY_RETRY_MS)
    }
    this.logPortrait('warn', 'portrait-startup-empty-registry',
      '启动补跑等待 workspace 注册表超时；本轮不执行，避免把已有项目误标为下线')
  }

  dispose(): void {
    // Returns immediately; a turn already in flight is left to finish.
    this.closed = true
    this.clearScheduledTimer()
    const session = this.liveSession
    this.liveSession = undefined
    if (session !== undefined) void session.dispose().catch(() => { /* best-effort */ })
  }

  /**
   * Requeue everything and run a batch in the background — a batch takes minutes, so the HTTP
   * caller must not wait. The batch id, failure counts, and session stay put: only the queue
   * position is rewound (see `PortraitLedgerStore.resetAll`).
   */
  async refreshAll(): Promise<{ reset: number }> {
    const reset = await this.options.entries.resetAll()
    this.logPortrait('info', 'portrait-manual-refresh', `手动触发全量更新（重置 ${String(reset)} 条）`)
    void this.runBatch('manual').catch((error: unknown) => {
      this.logPortrait('warn', 'portrait-manual-refresh-failed', errorText(error))
    })
    return { reset }
  }

  async runBatch(reason: 'scheduled' | 'manual' | 'startup'): Promise<void> {
    if (this.closed || this.batchActive) return
    this.batchActive = true
    try {
      this.logPortrait('info', 'portrait-batch-start', `开始全量检查（${reason}）`)
      for (let step = 0; step < MAX_BATCH_STEPS; step += 1) {
        if (this.closed) break
        const worked = await this.tick()
        if (!worked) break
      }
    } finally {
      this.batchActive = false
    }
  }

  async tick(): Promise<boolean> {
    if (this.closed) return false
    if (this.turnInFlight) return false
    if (!this.isOwnerSafe()) return false
    if (this.currentTime() < this.openBackoffAfter) return false
    this.turnInFlight = true
    try {
      await this.options.entries.load()
      const workspaces = this.options.listWorkspaces()
      if (workspaces.length === 0 && this.options.entries.ledger().workspaces.length > 0) {
        this.logPortrait('warn', 'portrait-workspaces-not-ready',
          'workspace 注册表为空但台账已有项目，跳过本轮 sync（避免误标下线）')
        return false
      }
      const sync = await this.options.entries.sync(workspaces, this.options.batchOf(this.currentTime()))
      this.noteLedgerState(sync.rolled)
      await this.recycleCompactedSession()

      const candidate = this.nextWorkspace()
      if (candidate === undefined) return false
      const session = await this.ensureLiveSession()
      if (session === undefined) return false

      const target = await preparePortraitTarget(this.roundDependencies(), candidate)
      await this.options.entries.markInProgress(candidate.id, session.id)
      this.logPortrait('info', 'portrait-dispatch',
        `${candidate.id}（${candidate.path}，${target.portraitExists ? '增量更新' : '新建'}）→ session ${session.id}`)

      const { outcome, written } = await runPortraitTurn(this.roundDependencies(), target, session)
      await this.settleTurn(target, outcome, written)
      return true
    } catch (error) {
      this.logPortrait('warn', 'portrait-tick-failed', errorText(error))
      return false
    } finally {
      this.turnInFlight = false
    }
  }

  // ─── Candidates ──────────────────────────────────────────────────────────

  /**
   * `in_progress` first, then `pending`; path order keeps results stable when the registry reorders.
   *
   * `attempts` is a failure record, not a gate — "stop trying this batch" is `disabled`, which
   * `markFailed` sets at the cap. A manual refresh clears `disabled` but keeps `attempts`, so a
   * failed project can be requeued without losing its count.
   */
  private nextWorkspace(): PortraitWorkspaceRecord | undefined {
    const now = this.currentTime()
    const pool = this.options.entries.ledger().workspaces.filter(entry => {
      if (entry.disabled === true) return false
      if ((entry.attempts ?? 0) >= PORTRAIT_ATTEMPT_CAP) return false
      if (entry.status === 'done') return false
      const until = this.retryAfter.get(entry.id)
      return until === undefined || until <= now
    })
    if (pool.length === 0) return undefined
    const rank = (entry: PortraitWorkspaceRecord): number => (entry.status === 'in_progress' ? 0 : 1)
    return [...pool].sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path))[0]
  }

  private noteLedgerState(rolled: boolean): void {
    const counts = new Map<string, number>()
    for (const entry of this.options.entries.ledger().workspaces) {
      const key = entry.disabled === true ? 'disabled' : entry.status
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    const signature = [...counts.entries()].sort().map(([key, value]) => `${key}=${String(value)}`).join(' ')
    if (signature === this.lastLedgerSignature && !rolled) return
    this.lastLedgerSignature = signature
    this.logPortrait('info', 'portrait-state', `${signature || '（空台账）'}；批次=${this.options.entries.ledger().batch}`)
  }

  private roundDependencies(): PortraitRoundDeps {
    return {
      portraitWritten: this.options.portraitWritten,
      outputFileFor: this.options.outputFileFor,
      indexFile: this.options.indexFile,
      log: this.logPortrait,
    }
  }

  // ─── Sessions ────────────────────────────────────────────────────────────

  private async ensureLiveSession(): Promise<PortraitSessionFace | undefined> {
    if (this.liveSession !== undefined) return this.liveSession
    const stored = this.options.entries.ledger().session?.sessionId
    // Empty string means the last tick discarded the session; create a new one so static guidance
    // and this round's context are assembled from scratch.
    const saved = stored === undefined || stored === '' ? undefined : stored
    try {
      const session = await this.options.openSession(saved, () => {
        if (this.sessionCompacted) return
        this.sessionCompacted = true
        this.logPortrait('info', 'portrait-session-compacted',
          '当前会话发生了上下文压缩，下一拍换一个新会话（历史已撑满，堆不会自己降）')
      })
      if (saved !== undefined && !session.resumed) {
        this.logPortrait('warn', 'portrait-session-replaced', `台账里的会话 ${saved} 已不可续跑，改用新会话 ${session.id}`)
        await this.options.entries.saveSession({ sessionId: session.id })
      } else if (saved === undefined) {
        await this.options.entries.saveSession({ sessionId: session.id, createdAt: this.currentTime() })
      }
      this.liveSession = session
      this.sessionFaultCount = 0
      this.sessionCompacted = false
      this.logPortrait('info', 'portrait-session', `${session.id}（${session.resumed ? '续跑' : '新建'}）`)
      return session
    } catch (error) {
      this.logPortrait('warn', 'portrait-session-failed', errorText(error))
      this.openBackoffAfter = this.currentTime() + SESSION_RETRY_BACKOFF_MS
      if (saved !== undefined) {
        // The saved session is unusable (usually still live in another instance).
        // Clear it and immediately try one fresh session; stopping the whole batch
        // here would leave unfinished `in_progress` work until the next day.
        await this.options.entries.saveSession({ sessionId: '' }).catch(() => { /* best-effort */ })
        this.logPortrait('warn', 'portrait-session-replaced', `台账里的会话 ${saved} 已不可用，立即新建一次`)
        return await this.ensureLiveSession()
      }
      return undefined
    }
  }

  /**
   * Dropping the reference is not enough: the agent (tools, prompt, full history) hangs off the
   * handle, so without a real dispose the heap keeps growing. Clearing the stored id sends the next
   * tick down the create branch.
   */
  private async discardSession(reason: string): Promise<void> {
    const session = this.liveSession
    this.liveSession = undefined
    this.sessionFaultCount = 0
    this.sessionCompacted = false
    this.logPortrait('warn', 'portrait-session-dropped', `${reason}；下一拍新建会话，静态指导与每轮上下文从头组装`)
    if (session !== undefined) await session.dispose().catch(() => { /* best-effort */ })
    await this.options.entries.saveSession({ sessionId: '' }).catch(() => { /* best-effort */ })
  }

  private async recycleCompactedSession(): Promise<void> {
    if (!this.sessionCompacted || this.liveSession === undefined) return
    this.sessionCompacted = false
    await this.discardSession('会话发生了上下文压缩，换一个新会话（历史已撑满，堆不会自己降）')
  }

  // ─── Settlement ──────────────────────────────────────────────────────────

  /**
   * The file decides, not the model's self-report. Publishing happens after the local state is
   * settled; a publish failure is logged but never undoes `done`.
   */
  private async settleTurn(target: PortraitTarget, outcome: PortraitTurnOutcome, written: boolean): Promise<void> {
    if (!outcome.ok) {
      this.sessionFaultCount += 1
      if (this.sessionFaultCount >= SESSION_FAULTS_TO_REBUILD) {
        await this.discardSession(`连续 ${String(this.sessionFaultCount)} 轮 turn 异常，重建会话（最近一次：${outcome.error}）`)
      }
    }
    if (outcome.ok && written) {
      await this.options.entries.markDone(target.id)
      this.logPortrait('info', 'portrait-done', `${target.id} → ${target.outputFile}（索引 ${target.indexFile} 由会话同步更新）`)
      await this.options.entries.saveSession({ failures: 0 })
      // Portrait first, then this instance's project index; both best-effort.
      if (this.options.publishPortrait !== undefined) {
        try {
          await this.options.publishPortrait(target)
        } catch (error) {
          this.logPortrait('warn', 'portrait-publish-failed', `${target.id}：上报共享库失败（本机肖像已生成）：${errorText(error)}`)
        }
      }
      if (this.options.publishIndex !== undefined) {
        try {
          await this.options.publishIndex()
        } catch (error) {
          this.logPortrait('warn', 'index-publish-failed', `上报项目索引失败（本机不受影响）：${errorText(error)}`)
        }
      }
      return
    }

    const reason = outcome.ok
      ? '这一轮正常结束了，但肖像文件没有落地（文件不存在或大小为 0）'
      : outcome.error
    await this.options.entries.markFailed(target.id, reason)
    const entry = this.options.entries.ledger().workspaces.find(item => item.id === target.id)
    const attempts = entry?.attempts ?? 1
    this.retryAfter.set(target.id, this.currentTime() + RETRY_BACKOFF_MS * attempts)
    this.logPortrait('warn', 'portrait-failed',
      `${target.id} 第 ${String(attempts)}/${String(PORTRAIT_ATTEMPT_CAP)} 次失败：${reason}`
      + (attempts >= PORTRAIT_ATTEMPT_CAP ? '（本批次不再试它）' : ''))
    await this.options.entries.saveSession({ failures: this.sessionFaultCount, lastError: reason }).catch(() => { /* best-effort */ })
  }

  // ─── Timer / gates ───────────────────────────────────────────────────────

  private isOwnerSafe(): boolean {
    // A lease read can throw; that counts as "not the owner".
    if (this.options.isOwner === undefined) return true
    try {
      return this.options.isOwner() !== false
    } catch {
      return false
    }
  }

  private currentTime(): number {
    return this.options.now?.() ?? Date.now()
  }

  private scheduleNextRun(): void {
    if (this.closed) return
    const now = this.currentTime()
    const at = nextPortraitRunAt(now)
    const minutes = Math.max(0, Math.round((at - now) / 60_000))
    this.logPortrait('info', 'portrait-scheduled', `下一次全量检查 ${new Date(at).toLocaleString()}（约 ${String(minutes)} 分钟后）`)
    this.scheduleRun(at - now, () => {
      void this.runBatch('scheduled')
        .catch((error: unknown) => { this.logPortrait('warn', 'portrait-batch-failed', errorText(error)) })
        .finally(() => { this.scheduleNextRun() })
    })
  }

  private scheduleRun(delayMs: number, run: () => void | Promise<void>): void {
    if (this.closed) return
    this.clearScheduledTimer()
    this.timerHandle = (this.options.setTimer ?? defaultSetTimer)(run, delayMs)
  }

  private clearScheduledTimer(): void {
    if (this.timerHandle === undefined) return
    ;(this.options.clearTimer ?? defaultClearTimer)(this.timerHandle)
    this.timerHandle = undefined
  }
}

function defaultSetTimer(run: () => void | Promise<void>, ms: number): unknown {
  const timer = setTimeout(() => {
    void Promise.resolve(run()).catch((error: unknown) => {
      portraitConsoleLogger('warn', 'portrait-tick-threw', errorText(error))
    })
  }, ms)
  // Unref: a sleeping portrait service must never hold the host open.
  timer.unref?.()
  return timer
}

function defaultClearTimer(handle: unknown): void {
  clearTimeout(handle as Parameters<typeof clearTimeout>[0])
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Unref'd delay: waiting for startup readiness must not hold the host open. */
function delay(ms: number): Promise<void> {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms)
    timer.unref?.()
  })
}
