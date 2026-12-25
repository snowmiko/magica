/**
 * Project portrait ledger — `$DSH_HOME/storages/castboard/worklabs/workspaces.json`.
 *
 * One file holds the batch id (one batch per day), the long-lived portrait session, and per-project
 * progress. The batch id expires yesterday's results at the day boundary while a single batch never
 * rewrites a portrait twice; the session block lets a restart or hot reload resume the same agent.
 *
 * Only the lease holder writes; other `dsh web` processes read, otherwise the two would overwrite
 * each other's progress.
 *
 * Persisted `status` is only `pending` / `in_progress` / `done`. "Running" and "failed" are derived:
 * running is `in_progress` with `startedAt`; failed is `pending` with `attempts` / `error`, and
 * `disabled` once the cap is hit.
 *
 * @module dsh-magica-castboard/host/portrait/store
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { eventLog } from '../shared/event-log.ts'
import { errorMessage as errorText, parseLedger } from './codec.ts'

export type PortraitLogger = (level: 'info' | 'warn', event: string, detail?: string) => void

// Same `[castboard]` prefix as the rest of the host, so one grep gives one timeline.
export const portraitConsoleLogger: PortraitLogger = (level, event, detail) => {
  eventLog(level, event, detail ?? '')
}

export type PortraitPhase = 'pending' | 'in_progress' | 'done'

export interface PortraitWorkspaceRecord {
  id: string
  path: string
  title: string
  status: PortraitPhase
  /**
   * No longer scanned: gone from the registry, or failed up to the cap.
   *
   * The record is kept, not deleted: when the project returns it is recognized (flag cleared,
   * progress preserved), so an already written portrait is not rewritten.
   */
  disabled?: boolean
  // Failure count in this batch; the cap disables the entry.
  attempts?: number
  error?: string
  startedAt?: number
  doneAt?: number
}

export interface PortraitSessionState {
  /** Empty string = discarded on purpose; create a new session on the next tick. */
  sessionId?: string
  createdAt?: number
  lastWorkspaceId?: string
  failures?: number
  lastError?: string
}

export interface PortraitLedgerData {
  batch: string
  session?: PortraitSessionState
  workspaces: PortraitWorkspaceRecord[]
}

/** Consecutive failures reaching this count → leave the project alone for the rest of the batch. */
export const PORTRAIT_ATTEMPT_CAP = 3

export function portraitBatchDate(epochMs: number): string {
  const at = new Date(epochMs)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
}

export interface PortraitRefreshResult {
  readonly rolled: boolean
  readonly added: number
  readonly disabled: number
  readonly total: number
  readonly changed: boolean
}

export interface PortraitLedgerDeps {
  readonly file: string
  readonly now: () => number
  readonly canWrite: () => boolean
  readonly log?: PortraitLogger
}

export class PortraitLedgerStore {
  private ledgerState: PortraitLedgerData = { batch: '', workspaces: [] }
  private loaded = false
  private readonly ledgerFilePath: string
  private readonly clockNow: () => number
  private readonly writeAllowed: () => boolean
  private readonly logPortrait: PortraitLogger

  constructor(deps: PortraitLedgerDeps) {
    this.ledgerFilePath = deps.file
    this.clockNow = deps.now
    this.writeAllowed = deps.canWrite
    this.logPortrait = deps.log ?? portraitConsoleLogger
  }

  get path(): string {
    return this.ledgerFilePath
  }

  /**
   * Missing, empty, and corrupt all read as an empty ledger. An empty file is a placeholder someone
   * created by hand, so it is not worth a warning.
   */
  async load(): Promise<void> {
    if (this.loaded) return
    this.loaded = true
    try {
      const text = await readFile(this.ledgerFilePath, 'utf8')
      this.ledgerState = text.trim() === '' ? { batch: '', workspaces: [] } : parseLedger(text)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logPortrait('warn', 'portrait-ledger-unreadable', `${this.ledgerFilePath}：${errorText(error)}`)
      }
      this.ledgerState = { batch: '', workspaces: [] }
    }
  }

  ledger(): PortraitLedgerData {
    return this.ledgerState
  }

  /**
   * Reconcile against the latest registry.
   *
   * A new batch requeues everything (status, `disabled`, timestamps) but keeps the session. Within
   * the same batch, new projects join as `pending`, missing ones become `disabled`, and returning
   * ones keep their progress — a `done` portrait is not rewritten.
   */
  async sync(list: ReadonlyArray<{ id: string; path: string; title: string }>, batch: string): Promise<PortraitRefreshResult> {
    await this.load()
    const previousBatch = this.ledgerState.batch
    const before = JSON.stringify(this.ledgerState)
    const rolled = previousBatch !== batch
    let added = 0
    let disabled = 0

    if (rolled) {
      const known = new Set(this.ledgerState.workspaces.map(entry => entry.id))
      this.ledgerState = {
        batch,
        // The session survives the rollover: the same agent is reused all day.
        ...(this.ledgerState.session === undefined ? {} : { session: this.ledgerState.session }),
        workspaces: list.map(item => ({
          id: item.id,
          path: item.path,
          title: item.title,
          status: 'pending' as const,
        })),
      }
      added = list.filter(item => !known.has(item.id)).length
      if (this.ledgerState.workspaces.length > 0) {
        this.logPortrait('info', 'portrait-batch-rolled',
          `${previousBatch === '' ? '（初建）' : `${previousBatch} → ${batch}`}，`
          + `${String(list.length)} 个项目全部重排为 pending`)
      }
    } else {
      const incoming = new Map(list.map(item => [item.id, item]))
      const next: PortraitWorkspaceRecord[] = []
      for (const item of list) {
        const previous = this.ledgerState.workspaces.find(entry => entry.id === item.id)
        if (previous === undefined) {
          added += 1
          next.push({ id: item.id, path: item.path, title: item.title, status: 'pending' })
          continue
        }
        // `disabled` has two sources and they must be handled separately: "gone from the registry"
        // is cleared when the project returns (progress preserved), while "failed up to the cap in
        // this batch" must stay — clearing it would allow another retry. Only the manual refresh
        // clears that one explicitly.
        const updated: PortraitWorkspaceRecord = { ...previous, path: item.path, title: item.title }
        if (updated.disabled === true && (updated.attempts ?? 0) < PORTRAIT_ATTEMPT_CAP) delete updated.disabled
        next.push(updated)
      }
      for (const gone of this.ledgerState.workspaces) {
        if (incoming.has(gone.id)) continue
        if (gone.disabled !== true) disabled += 1
        next.push({ ...gone, disabled: true })
      }
      if (added > 0 || disabled > 0) {
        this.logPortrait('info', 'portrait-ledger-synced',
          `新增 ${String(added)} 个、下线 ${String(disabled)} 个（不扫描），共 ${String(next.length)} 个`)
      }
      this.ledgerState = { ...this.ledgerState, workspaces: next }
    }

    const changed = JSON.stringify(this.ledgerState) !== before
    if (changed) await this.save()
    return { rolled, added, disabled, total: this.ledgerState.workspaces.length, changed }
  }

  async markInProgress(id: string, sessionId: string): Promise<void> {
    const entry = this.findEntry(id)
    if (entry === undefined) return
    entry.status = 'in_progress'
    entry.startedAt = this.clockNow()
    delete entry.error
    this.ledgerState.session = { ...(this.ledgerState.session ?? {}), sessionId, lastWorkspaceId: id }
    await this.save()
  }

  async markDone(id: string): Promise<void> {
    const entry = this.findEntry(id)
    if (entry === undefined) return
    entry.status = 'done'
    entry.doneAt = this.clockNow()
    delete entry.error
    entry.attempts = 0
    await this.save()
  }

  /**
   * Back to `pending` with one more failure. The count is capped so repeated manual refreshes do
   * not turn "attempt n/3" in the log into nonsense.
   */
  async markFailed(id: string, reason: string): Promise<void> {
    const entry = this.findEntry(id)
    if (entry === undefined) return
    entry.attempts = Math.min((entry.attempts ?? 0) + 1, PORTRAIT_ATTEMPT_CAP)
    entry.error = reason
    entry.status = 'pending'
    if (entry.attempts >= PORTRAIT_ATTEMPT_CAP) entry.disabled = true
    await this.save()
  }

  async saveSession(patch: Partial<PortraitSessionState>): Promise<void> {
    this.ledgerState.session = { ...(this.ledgerState.session ?? {}), ...patch }
    await this.save()
  }

  /**
   * A turn marked `in_progress` cannot survive a process restart. Put those entries
   * back in the queue so the next batch can resume them instead of leaving an
   * unreachable row forever.
   *
   * @returns number of recovered entries.
   */
  async recoverInProgress(): Promise<number> {
    await this.load()
    const recovered = this.ledgerState.workspaces.filter(entry => entry.status === 'in_progress')
    if (recovered.length === 0) return 0
    for (const entry of recovered) entry.status = 'pending'
    this.logPortrait('warn', 'portrait-in-progress-recovered',
      `${String(recovered.length)} 个项目上次在 in_progress 中断，已复位为 pending`)
    await this.save()
    return recovered.length
  }

  /**
   * Manual refresh: requeue everything but keep the batch id, failure counts, and session — it is an
   * immediate rerun, not a fake new day.
   */
  async resetAll(): Promise<number> {
    await this.load()
    const count = this.ledgerState.workspaces.length
    if (count === 0) return 0
    for (const entry of this.ledgerState.workspaces) {
      entry.status = 'pending'
      entry.attempts = 0
      delete entry.disabled
      delete entry.error
      delete entry.startedAt
      delete entry.doneAt
    }
    this.logPortrait('info', 'portrait-ledger-reset', `${String(count)} 个项目已重置为 pending（手动全量更新）`)
    await this.save()
    return count
  }

  async save(): Promise<void> {
    // Lease holder only; tmp + rename in the same directory so a crash never leaves half a file.
    if (!this.writeAllowed()) {
      this.logPortrait('warn', 'portrait-ledger-readonly', `${this.ledgerFilePath}：本进程不是租约主人，跳过写入`)
      return
    }
    const text = `${JSON.stringify(this.ledgerState, null, 2)}\n`
    const tmp = `${this.ledgerFilePath}.tmp`
    try {
      await mkdir(dirname(this.ledgerFilePath), { recursive: true })
      await writeFile(tmp, text, 'utf8')
      await rename(tmp, this.ledgerFilePath)
    } catch (error) {
      this.logPortrait('warn', 'portrait-ledger-write-failed', `${this.ledgerFilePath}：${errorText(error)}`)
    }
  }

  private findEntry(id: string): PortraitWorkspaceRecord | undefined {
    return this.ledgerState.workspaces.find(entry => entry.id === id)
  }
}
