/**
 * One storage directory has one writer. The ledger is a single file rewritten whole with no
 * cross-process lock, so two dsh web instances sharing a directory would overwrite each
 * other — and a later starter's startup reconciliation would mark the other process's live
 * executions as failed. The lease at `<storage dir>/castboard.pid` makes exactly one process
 * the owner (writes, scheduled releases, dispatch, startup reconciliation, execution
 * control) and leaves the rest read-only; reads keep working everywhere.
 *
 * A missing/corrupt file or a stale heartbeat can be claimed by a synchronous atomic write
 * plus a read-back, so of two simultaneous claimants only the one that reads back its own
 * instanceId wins. The owner re-checks on every heartbeat and demotes immediately once the
 * file is no longer its own. A secondary retries every tick and takes over as soon as the
 * owner shuts down; the caller catches up in `onPromoted`. The file is deleted on dispose
 * only while we still own it.
 *
 * The owner-only `magicaCastboardHost` service exposes this lease to imp/lark; without it
 * their plugin fibers stay PENDING, so one lease also means one set of madoka writers.
 *
 * Liveness has two signals: the recorded pid must still exist (otherwise the lease is
 * taken over immediately), and the heartbeat must be fresher than `staleMs` (covers a
 * still-running but stuck owner; a reused pid therefore falls back to the heartbeat).
 * The file is tiny and touched once per heartbeat, so sync I/O keeps the role settled
 * before assembly and serializes heartbeat and claim naturally.
 *
 * @module dsh-magica-castboard/host/ledger/lease
 */
import { readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

import { eventLog } from '../shared/event-log.ts'
import { persistJson } from './atomic.ts'

export const LEASE_FILE = 'castboard.pid'

/** Must stay comfortably below {@link DEFAULT_STALE_MS} so a live owner is never stolen from. */
export const LEASE_HEARTBEAT_MS = 15_000

/** After this long without an update the holder is considered gone and the lease may be taken. */
export const DEFAULT_STALE_MS = 30_000

// Aliases so callers can use the name that fits their semantics.
export const HEARTBEAT_MS = LEASE_HEARTBEAT_MS
export const STALE_MS = DEFAULT_STALE_MS

export interface LeaseSnapshot {
  /** Diagnostic only; liveness is decided by the heartbeat. */
  pid: number
  instanceId: string
  since: number
  heartbeatAt: number
}

export type LeaseMode = 'owner' | 'secondary'

export interface LeaseServiceDeps {
  /** Storage directory. Mutually exclusive with `file`. */
  dir?: string
  /** Full lease file path. Mutually exclusive with `dir`. */
  file?: string
  instanceId: string
  pid?: number
  now?: () => number
  heartbeatMs?: number
  staleMs?: number
  /** Process liveness probe; defaults to {@link isPidAlive}. Injectable for tests. */
  pidAlive?: (pid: number) => boolean
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
  /**
   * Called when the role is promoted from secondary to owner. Not called when the first
   * `start()` already acquires the lease — the caller handles that path synchronously.
   */
  onPromoted?: () => void | Promise<void>
  /** Called when the role drops back to secondary; owner-only work must stop immediately. */
  onDemoted?: () => void
}

/** Anything with the wrong shape counts as "no lease" and may therefore be claimed. */
export function decodeLeaseSnapshot(raw: string | undefined): LeaseSnapshot | undefined {
  if (raw === undefined) return undefined
  try {
    const parsed = JSON.parse(raw) as Partial<LeaseSnapshot>
    if (typeof parsed.instanceId !== 'string' || parsed.instanceId.length === 0) return undefined
    if (typeof parsed.pid !== 'number' || !Number.isFinite(parsed.pid)) return undefined
    if (typeof parsed.heartbeatAt !== 'number' || !Number.isFinite(parsed.heartbeatAt)) return undefined
    return {
      pid: parsed.pid,
      instanceId: parsed.instanceId,
      since: typeof parsed.since === 'number' && Number.isFinite(parsed.since) ? parsed.since : parsed.heartbeatAt,
      heartbeatAt: parsed.heartbeatAt,
    }
  } catch {
    return undefined
  }
}

/**
 * Whether `pid` still names a running process.
 *
 * `kill(pid, 0)` is only a probe: `EPERM` means the process exists but belongs to another
 * user, while `ESRCH` (or an invalid pid) means it is gone. A reused pid still looks alive,
 * which is why the heartbeat stale check remains the fallback.
 */
export function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as { code?: unknown }).code === 'EPERM'
  }
}

// One shot, unref'd so the heartbeat never keeps the process alive.
function defaultSetTimer(fn: () => void, ms: number): unknown {
  const timer = setTimeout(() => {
    try {
      fn()
    } catch (error) {
      eventLog('warn', 'lease-refresh-failed', error instanceof Error ? error.message : String(error))
    }
  }, ms)
  timer.unref?.()
  return timer
}

function defaultClearTimer(handle: unknown): void {
  clearTimeout(handle as Parameters<typeof clearTimeout>[0])
}

export class LedgerLease {
  private readonly filePath: string
  private readonly instanceId: string
  private readonly pidValue: number
  private readonly deps: LeaseServiceDeps
  private role: LeaseMode = 'secondary'
  private holderSnapshot: LeaseSnapshot | undefined
  private handle: unknown
  private disposed = false
  /** Each hook fires once per transition, so heartbeat jitter cannot start work twice. */
  private promoted = false
  private demoted = false
  private started = false

  constructor(deps: LeaseServiceDeps) {
    const file = deps.file ?? (deps.dir === undefined ? undefined : join(deps.dir, LEASE_FILE))
    if (file === undefined) throw new Error('StorageLease requires a dir or a file path')
    this.filePath = file
    this.instanceId = deps.instanceId
    this.pidValue = deps.pid ?? process.pid
    this.deps = deps
  }

  get file(): string {
    return this.filePath
  }

  get pid(): number {
    return this.pidValue
  }

  get currentRole(): LeaseMode {
    return this.role
  }

  isOwner(): boolean {
    return this.role === 'owner'
  }

  holder(): LeaseSnapshot | undefined {
    return this.holderSnapshot
  }

  /**
   * Settle the role synchronously, then arm the heartbeat. Synchronous on purpose: the
   * caller assembles the remaining components by role immediately afterwards.
   */
  start(): LeaseMode {
    if (this.disposed) return 'secondary'
    try {
      this.syncSnapshot(decodeLeaseSnapshot(this.readRaw()))
    } catch (error) {
      eventLog('warn', 'lease-load-failed', error instanceof Error ? error.message : String(error))
    }
    this.arm()
    this.started = true
    return this.role
  }

  /** Stop the heartbeat and delete the file only if the lease is still ours. */
  dispose(): void {
    this.disposed = true
    this.clearTimer()
    if (this.role !== 'owner') return
    this.role = 'secondary'
    try {
      const holder = decodeLeaseSnapshot(this.readRaw())
      if (holder?.instanceId !== this.instanceId) return
      unlinkSync(this.filePath)
    } catch {
      /* already gone, or lost the race */
    }
  }

  // ---------------------------------------------------------------- internals

  private get heartbeatMs(): number {
    return this.deps.heartbeatMs ?? LEASE_HEARTBEAT_MS
  }

  private get staleMs(): number {
    return this.deps.staleMs ?? DEFAULT_STALE_MS
  }

  private arm(): void {
    if (this.disposed) return
    this.handle = (this.deps.setTimer ?? defaultSetTimer)(() => { this.tick() }, this.heartbeatMs)
  }

  private tick(): void {
    this.handle = undefined
    if (this.disposed) return
    try {
      this.syncSnapshot(decodeLeaseSnapshot(this.readRaw()))
    } catch (error) {
      eventLog('warn', 'lease-refresh-failed', error instanceof Error ? error.message : String(error))
    } finally {
      this.arm()
    }
  }

  private syncSnapshot(holder: LeaseSnapshot | undefined): void {
    const now = this.deps.now?.() ?? Date.now()
    const mine = holder !== undefined && holder.instanceId === this.instanceId

    if (this.role === 'owner') {
      if (mine && holder !== undefined) {
        this.holderSnapshot = holder
        this.write({ ...holder, heartbeatAt: now })
        return
      }
      // The heartbeat stalled long enough that the lease went to someone else — stop writing now.
      this.role = 'secondary'
      this.holderSnapshot = holder
      eventLog('warn', 'lease-revoked', `pid ${holder?.pid ?? '?'}; this host is now read-only`)
      // A future promotion must be able to notify again.
      this.promoted = false
      if (!this.demoted) {
        this.demoted = true
        try {
          this.deps.onDemoted?.()
        } catch (error) {
          eventLog('warn', 'lease-demote-handler-failed', error instanceof Error ? error.message : String(error))
        }
      }
      return
    }

    if (mine && holder !== undefined) {
      // Another module instance in this process left the file behind: keep ownership.
      this.role = 'owner'
      this.holderSnapshot = holder
      this.write({ ...holder, heartbeatAt: now })
      return
    }

    const pidAlive = holder === undefined || (this.deps.pidAlive ?? isPidAlive)(holder.pid)
    if (holder === undefined || !pidAlive || now - holder.heartbeatAt >= this.staleMs) {
      this.acquire(now)
      return
    }

    this.role = 'secondary'
    this.holderSnapshot = holder
  }

  /** Atomic replace plus read-back: of concurrent claimants only one reads back its own id. */
  private acquire(now: number): void {
    try {
      this.write({
        pid: this.pidValue,
        instanceId: this.instanceId,
        since: now,
        heartbeatAt: now,
      })
    } catch (error) {
      eventLog('warn', 'lease-acquire-failed', error instanceof Error ? error.message : String(error))
      this.role = 'secondary'
      return
    }
    const after = decodeLeaseSnapshot(this.readRaw())
    if (after?.instanceId === this.instanceId) {
      const promoted = this.role === 'secondary'
      this.role = 'owner'
      this.holderSnapshot = after
      // Owner again: a later loss may notify once more.
      this.demoted = false
      // Acquisition during the first `start()` is not a promotion; the caller starts that work itself.
      if (promoted && this.started) this.notifyPromoted()
      return
    }
    this.role = 'secondary'
    this.holderSnapshot = after
  }

  private notifyPromoted(): void {
    const hook = this.deps.onPromoted
    if (this.promoted || hook === undefined) return
    this.promoted = true
    void Promise.resolve()
      .then(() => hook())
      .catch((error: unknown) => {
        eventLog('warn', 'lease-promote-handler-failed', error instanceof Error ? error.message : String(error))
      })
  }

  private write(holder: LeaseSnapshot): void {
    persistJson(this.filePath, holder)
  }

  // A failed read means "no lease", never an exception.
  private readRaw(): string | undefined {
    try {
      return readFileSync(this.filePath, 'utf8')
    } catch {
      return undefined
    }
  }

  private clearTimer(): void {
    if (this.handle === undefined) return
    ;(this.deps.clearTimer ?? defaultClearTimer)(this.handle)
    this.handle = undefined
  }
}

/** Public runtime face name retained for API compatibility. */
export type StorageLease = LedgerLease
