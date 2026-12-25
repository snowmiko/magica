/**
 * Polling for pending issues online: merge "issues still `pending` under this machine's name" into the local ledger.
 *
 * A round has only four steps:
 *
 * ```
 * pull (local pending) -> pre-filter -> CAS claim -> cwd resolution -> normalize -> mergeRemote
 * ```
 *
 * Three rules:
 *
 * 1. **Filter before claiming**: claiming pushes the online status from `pending` to `accepted`. If a record is
 *    bound to be skipped during merge (tombstone, invalid id, already settled locally), claiming it early would
 *    needlessly corrupt the online status and hide it from other instances.
 * 2. **Schedule the next round only after the current one finishes**: no overlapping runs or pile-up; a slow round costs only that tick.
 * 3. **Log failures once**: a broken network emitting a warn every 3 seconds would drown the log, so log only at the
 *    "healthy -> failed" transition and at recovery.
 *
 * Only the storage lease holder should start it; read-only processes cannot write the ledger and catch up with the
 * holder's results from disk via `IssueStore.reloadIfChanged()`.
 *
 * @module dsh-magica-castboard/host/pipeline/sync
 */
import { normalizeIssueSource } from '../shared/wire.ts'
import { mapLimit } from '../shared/async.ts'
import { eventLog } from '../shared/event-log.ts'
import {
  type RemoteIssueDraft,
  type RemoteMergeReport,
  type Urgency,
} from '../model.ts'
import type { IssueStore } from '../ledger/issue-store.ts'
import { normalizeTimestamp, normalizeUrgency } from './merge.ts'
import {
  applyMergeReport as applyReport,
  clampTitle,
  detailOf,
  emptySyncTick as emptyTick,
  errorMessage as errorText,
  metaText,
  parseDependsOn,
  parseMeta,
  parsePermission,
  text,
  titleOf,
  type RemoteIssueView,
  type SyncTickResult,
} from './sync-codec.ts'

export type { RemoteIssueView, SyncTickResult } from './sync-codec.ts'

export const DEFAULT_SYNC_INTERVAL_MS = 3_000

/** How long to wait before retrying a failed `cwd` resolution (ms). */
const PROJECT_RETRY_MS = 5 * 60_000

/** How many ticks between title refreshes (`3s x 20 ~ 60s`). */
const TITLE_REFRESH_EVERY = 20

/** Concurrency limit for `cwd -> project` resolution (the libuv thread pool has only 4 slots). */
const PROJECT_CONCURRENCY = 4

export interface IssueClaimOutcome {
  claimed: readonly string[]
  failed: readonly { issueId: string; reason: string }[]
}

/** Pull and claim face (injected by the SDK; when absent the whole channel degrades to local-only). */
export interface IssueSyncFace {
  /** Issues still `pending` under this machine's name. */
  myInstanceIssues: (input: { status: 'pending'; instance: string; os?: string }) => Promise<readonly RemoteIssueView[]>
  /** Online CAS claim (`pending -> accepted`). */
  claim: (input: { issueIds: readonly string[]; expectedStatus: 'pending' }) => Promise<IssueClaimOutcome>
  /**
   * Latest titles of started issues (cloud is authoritative).
   *
   * The teamwork SDK has no combined method for this, so the face can stay empty: absent = do not refresh titles.
   */
  refreshTitles?: () => Promise<readonly { id: string; title: string }[]>
}

export interface SyncDeps {
  /** Issue ledger (the only merge outlet). */
  issues: IssueStore
  face?: IssueSyncFace
  /** This machine's instance id (`ip:port`). */
  instance: () => string
  /** Operating system id (needed by some shared-library queries). */
  os?: () => string | undefined
  /**
   * `cwd -> local workspaceId`; absent = leave all empty.
   *
   * A failed resolution (path missing / registry unavailable) is cached per cwd for {@link PROJECT_RETRY_MS},
   * so one remote path is not retried every 3 seconds.
   */
  resolveWorkspace?: (cwd: string) => Promise<string | undefined>
  refreshTitles?: () => Promise<readonly { id: string; title: string }[]>
  /** Whether this process holds the storage lease; checked every tick so a demotion between ticks is caught. */
  isOwner?: () => boolean
  /** Current time (epoch ms, injected in tests). */
  now?: () => number
  intervalMs?: number
  timers?: { set: (callback: () => void, delayMs: number) => unknown; clear: (handle: unknown) => void }
  log?: (level: 'info' | 'warn', event: string, detail?: string) => void
}

/** Pull polling. One instance = one pending timer; after `dispose()` there are no further side effects. */
export class IssueSyncService {
  private readonly options: SyncDeps
  private timerHandle: unknown
  private closed = false
  private running = false
  /** The last round is still in flight (this stops an external manual trigger from overlapping). */
  private roundInFlight = false
  /** Whether the last round failed (used only to debounce logging). */
  private lastRoundFailed = false
  private tickCount = 0
  private skippedTicks = 0
  /** Cross-tick cache for `cwd -> project` (`''` = failed resolution; `at` is used to compute the retry interval). */
  private readonly projectCache = new Map<string, { id: string; at: number }>()

  constructor(options: SyncDeps) {
    this.options = options
  }

  private get intervalMs(): number {
    const raw = this.options.intervalMs
    return raw !== undefined && Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_SYNC_INTERVAL_MS
  }

  start(): void {
    if (this.closed || this.running) return
    this.running = true
    this.scheduleNext(0)
  }

  /** Stop the timer. An in-flight round finishes on its own (it writes the complete ledger, never half a record). */
  dispose(): void {
    this.closed = true
    this.stopTimer()
  }

  async tick(): Promise<SyncTickResult> {
    const base = emptyTick()
    if (this.closed) return base
    const face = this.options.face
    if (face === undefined) return base
    if (!this.isOwnerSafe()) return { ...base, error: 'not-owner' }
    if (this.roundInFlight) {
      this.skippedTicks += 1
      if (this.skippedTicks % 10 === 1) {
        this.writeLog('info', 'issue-sync-skip', `上一轮还没走完，跳过第 ${String(this.skippedTicks)} 拍`)
      }
      return { ...base, error: 'busy' }
    }

    this.roundInFlight = true
    this.skippedTicks = 0
    const startedAt = this.clockNow()
    try {
      await this.options.issues.load()
      if (this.closed) return base

      await this.refreshTitlesWhenDue()
      if (this.closed) return base

      const views = await face.myInstanceIssues({
        status: 'pending',
        instance: this.options.instance(),
        ...(this.options.os?.() === undefined ? {} : { os: this.options.os?.() }),
      })
      if (this.closed) return base

      const { targets, claimable } = await this.filterClaimable(views)
      const claimed = await this.claimTargets(targets)
      if (claimed.length === 0) {
        if (views.length > 0) {
          this.writeLog('info', 'issue-sync-nothing-claimed', `拉到 ${String(views.length)} 条，但没有一条可以落到本地`)
        }
        this.logRecovery()
        return { ...base, fetched: views.length, claimable }
      }

      // The online CAS claim already moved pending -> accepted. Mirror that immediately
      // into the local index/detail before the slower merge, so the panel and router
      // never observe a claimed issue as still pending.
      await this.markClaimedRows(claimed)

      const projects = await this.resolveProjectIds(claimed)
      const drafts = this.toRemoteDrafts(claimed, projects)
      const report = await this.options.issues.mergeRemote(drafts, this.clockNow())
      const result = applyReport({ ...base, fetched: views.length, claimable, claimed: claimed.length }, report)
      this.writeLog(
        'info',
        'issue-sync-applied',
        `fetched=${String(result.fetched)} claimed=${String(result.claimed)}`
        + ` inserted=${String(result.inserted)} updated=${String(result.updated)}`
        + ` skipped=${String(result.skipped)} unchanged=${String(result.unchanged)}`
        + ` rejected=${String(result.rejected)}`,
      )
      const elapsed = this.clockNow() - startedAt
      if (elapsed > this.intervalMs) {
        this.writeLog('warn', 'issue-sync-slow', `本轮耗时 ${String(elapsed)}ms，超过间隔 ${String(this.intervalMs)}ms`)
      }
      this.logRecovery()
      return result
    } catch (error) {
      const message = errorText(error)
      if (!this.lastRoundFailed) {
        this.lastRoundFailed = true
        this.writeLog('warn', 'issue-sync-failed', message)
      }
      return { ...base, error: message }
    } finally {
      this.roundInFlight = false
    }
  }

  /**
   * Pre-filter: keep only the ids that would really be persisted during merge.
   *
   * The order is "pull -> claim -> merge", and claiming pushes the online status to `accepted`. Removing tombstones,
   * invalid ids and locally settled records first prevents the online status from being needlessly corrupted.
   */
  private async markClaimedRows(views: readonly RemoteIssueView[]): Promise<void> {
    for (const view of views) {
      const id = text(view.issueId)
      if (id === undefined) continue
      await this.options.issues.update(id, draft => {
        if (draft.status === 'pending') draft.status = 'accepted'
      }).catch(error => {
        this.writeLog('warn', 'issue-claim-local-status-failed', `${id}: ${errorText(error)}`)
      })
    }
  }

  private async filterClaimable(
    views: readonly RemoteIssueView[],
  ): Promise<{ targets: RemoteIssueView[]; claimable: number }> {
    const byId = new Map<string, RemoteIssueView>()
    for (const view of views) {
      const id = text(view.issueId)
      if (id === undefined) continue
      byId.set(id, { ...view, issueId: id })
    }
    if (byId.size === 0) return { targets: [], claimable: 0 }
    const ids = [...byId.keys()]
    const claimable = await this.options.issues.claimable(ids)
    const allowed = new Set(claimable)
    const targets = ids.filter(id => allowed.has(id)).map(id => byId.get(id)!)
    if (targets.length < ids.length) {
      this.writeLog(
        'info',
        'issue-claim-skipped',
        `跳过 ${String(ids.length - targets.length)} 条不值得认领的（墓碑 / 本地已决），线上状态保持不动`,
      )
    }
    return { targets, claimable: claimable.length }
  }

  /**
   * Claim this round's targets and return those actually won (input order is preserved).
   *
   * - no claim face configured (tests / offline) -> return as-is and persist as `pending`;
   * - the whole claim fails -> rethrow to {@link tick} and write nothing locally this round (rather wait for the next
   *   round than write a record that "local thinks it claimed but the cloud has not");
   * - accept only the `claimed` list: the `failed` ones belong to other instances.
   */
  private async claimTargets(targets: readonly RemoteIssueView[]): Promise<RemoteIssueView[]> {
    if (targets.length === 0) return []
    const claim = this.options.face?.claim
    if (claim === undefined) return [...targets]
    const outcome = await claim({
      issueIds: targets.map(view => view.issueId),
      expectedStatus: 'pending',
    })
    if (outcome.failed.length > 0) {
      const reasons = [...new Set(outcome.failed.map(item => item.reason))].join(',')
      this.writeLog(
        'info',
        'issue-claim-partial',
        `${String(outcome.claimed.length)} 条认领成功，${String(outcome.failed.length)} 条没抢到（${reasons}）`,
      )
    }
    const won = new Set(outcome.claimed)
    return targets.filter(view => won.has(view.issueId))
  }

  /**
   * Resolve every `cwd` seen in this round as a batch.
   *
   * A path is resolved once per round, and fields are mapped only after all resolutions finish; successful results
   * are cached across rounds, failures for {@link PROJECT_RETRY_MS}.
   */
  private async resolveProjectIds(views: readonly RemoteIssueView[]): Promise<Map<string, string>> {
    const now = this.clockNow()
    const paths = new Set<string>()
    for (const view of views) {
      const cwd = text(view.cwd)
      if (cwd !== undefined) paths.add(cwd)
    }

    const resolved = new Map<string, string>()
    const pending: string[] = []
    for (const cwd of paths) {
      const cached = this.projectCache.get(cwd)
      if (cached !== undefined && (cached.id !== '' || now - cached.at < PROJECT_RETRY_MS)) {
        resolved.set(cwd, cached.id)
        continue
      }
      pending.push(cwd)
    }

    const resolver = this.options.resolveWorkspace
    if (resolver !== undefined && pending.length > 0) {
      const ids = await mapLimit(pending, PROJECT_CONCURRENCY, async (cwd) => {
        try {
          return (await resolver(cwd)) ?? ''
        } catch (error) {
          this.writeLog('warn', 'issue-workspace-resolve-failed', `${cwd}: ${errorText(error)}`)
          return ''
        }
      })
      pending.forEach((cwd, index) => {
        const id = ids[index] ?? ''
        resolved.set(cwd, id)
        this.projectCache.set(cwd, { id, at: now })
      })
    } else {
      for (const cwd of pending) resolved.set(cwd, '')
    }

    if (paths.size > 0) {
      let missing = 0
      for (const id of resolved.values()) if (id === '') missing += 1
      this.writeLog(
        'info',
        'issue-projects-resolved',
        `${String(paths.size)} 个 cwd（去重后）：${String(paths.size - missing)} 个落到本机项目，${String(missing)} 个不存在或解析失败`,
      )
    }
    return resolved
  }

  private toRemoteDrafts(
    views: readonly RemoteIssueView[],
    projects: ReadonlyMap<string, string>,
  ): RemoteIssueDraft[] {
    const drafts: RemoteIssueDraft[] = []
    for (const view of views) {
      const id = text(view.issueId)
      if (id === undefined) continue
      const cwd = text(view.cwd)
      const meta = parseMeta(view.assignerMeta)
      const assigneeMeta = parseMeta(view.assigneeMeta)
      const permission = parsePermission(view.permission)
      const dependsOn = parseDependsOn(view.dependsOn)
      const urgency: Urgency = normalizeUrgency(view.urgency)
      const assigner = text(view.assigner)
      const assignerTask = text(view.assignerTask)
      const assignee = text(view.assignee)
      const assigneeTask = text(view.assigneeTask)
      const assigneeInstance = text(view.assigneeInstance)
      const source = normalizeIssueSource(text(view.source))
      const sourceInstance = text(view.sourceInstance)
      const projectId = typeof view.projectId === 'number' && Number.isInteger(view.projectId)
        ? view.projectId
        : undefined
      drafts.push({
        id,
        ...(projectId === undefined ? {} : { projectId }),
        title: titleOf(id, meta, view),
        detail: detailOf(meta, view),
        workspaceId: cwd === undefined ? '' : (projects.get(cwd) ?? ''),
        urgency,
        // Claimed -> accepted; no claim face (tests / offline) -> pending.
        ...(this.options.face?.claim === undefined ? {} : { status: 'accepted' as const }),
        ...(meta === undefined ? {} : { assignerMeta: meta }),
        ...(cwd === undefined ? {} : { cwd }),
        ...(permission === undefined ? {} : { permission }),
        ...(assigner === undefined ? {} : { assigner }),
        ...(assignerTask === undefined ? {} : { assignerTask }),
        ...(assignee === undefined ? {} : { assignee }),
        ...(assigneeTask === undefined ? {} : { assigneeTask }),
        ...(assigneeInstance === undefined ? {} : { assigneeInstance }),
        ...(assigneeMeta === undefined ? {} : { assigneeMeta }),
        ...(source === undefined ? {} : { source }),
        ...(sourceInstance === undefined ? {} : { sourceInstance }),
        ...(dependsOn.length === 0 ? {} : { dependsOn }),
        ...(view.createdAt === undefined ? {} : { createdAt: normalizeTimestamp(view.createdAt, this.clockNow()) }),
      })
    }
    return drafts
  }

  /**
   * Low-frequency refresh of started issues' titles.
   *
   * The main pull only fetches `pending`, so started records never enter the merge; yet titles are cloud-authoritative
   * (the dispatcher renames them after they run). Throttled by tick count, display fields only, and failure does not affect the main flow.
   */
  private async refreshTitlesWhenDue(): Promise<void> {
    this.tickCount += 1
    const due = this.tickCount === 1 || this.tickCount % TITLE_REFRESH_EVERY === 0
    const refresh = this.options.refreshTitles
    if (!due || refresh === undefined || this.closed) return
    try {
      const entries = await refresh()
      if (entries.length === 0 || this.closed) return
      const changed = await this.options.issues.refreshTitles(entries, this.clockNow())
      if (changed > 0) this.writeLog('info', 'issue-titles-refreshed', `${String(changed)} 条标题按云端刷新`)
    } catch (error) {
      this.writeLog('warn', 'issue-title-refresh-failed', errorText(error))
    }
  }

  private logRecovery(): void {
    if (!this.lastRoundFailed) return
    this.lastRoundFailed = false
    this.writeLog('info', 'issue-sync-recovered', '线上待规划拉取已恢复')
  }

  /** The `isOwner` implementation may throw (failed lease-file read); fold that to false here. */
  private isOwnerSafe(): boolean {
    try {
      return this.options.isOwner?.() !== false
    } catch {
      return false
    }
  }

  private clockNow(): number {
    return this.options.now?.() ?? Date.now()
  }

  /** Schedule the next round; this runs only after the last one finished, so the period is roughly interval + one round. */
  private scheduleNext(delayMs: number): void {
    if (this.closed) return
    this.stopTimer()
    const set = this.options.timers?.set ?? ((callback: () => void, ms: number) => {
      const timer = setTimeout(callback, ms)
      // Without unref, a short-lived host process would be held open and could not exit.
      timer.unref?.()
      return timer
    })
    this.timerHandle = set(() => {
      this.timerHandle = undefined
      void this.tick()
        .catch((error: unknown) => { this.writeLog('warn', 'issue-sync-tick-failed', errorText(error)) })
        .finally(() => { this.scheduleNext(this.intervalMs) })
    }, delayMs)
  }

  private stopTimer(): void {
    if (this.timerHandle === undefined) return
    const clear = this.options.timers?.clear ?? ((handle: unknown) => { clearTimeout(handle as Parameters<typeof clearTimeout>[0]) })
    clear(this.timerHandle)
    this.timerHandle = undefined
  }

  private writeLog(level: 'info' | 'warn', event: string, detail?: string): void {
    const sink = this.options.log
    if (sink !== undefined) {
      try {
        sink(level, event, detail)
        return
      } catch {
        // A broken logging face must not affect sync.
      }
    }
    eventLog(level, event, detail ?? '')
  }
}
