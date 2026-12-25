/**
 * Persistence for the task ledger, split into an index and per-task details.
 *
 * ```
 * <dir>/castboard-task.json   index: revision + every task summary
 * <dir>/castboard.settings.yaml   board settings (owned by `SettingsStore`, see settings.ts)
 * <dir>/tasks/<id>.json     full state of one task: definition, execution history, checklist
 * ```
 *
 * Without the split, one mutate would rewrite every execution history and checklist, and
 * `GET /state` would ship all of it to the browser. Now a card change writes one small file
 * plus the index, polling carries only summaries, and the response size stays bounded.
 *
 * `tasks/<id>.json` is the truth; the index is derived. The write order is fixed: details
 * first, then delete the details that vanished, then the index. A failed index write only
 * leaves it stale and `tasks/` can rebuild it; the opposite order would lose records.
 *
 * Memory still holds the full ledger. `mutate(ledger => …)` sees every task and readers get
 * frozen copies. Writes are serialized, and only the storage-lease owner may write.
 *
 * @module dsh-magica-castboard/host/ledger/task-store
 */
import { eventLog } from '../shared/event-log.ts'
import { mkdir, readFile, readdir, rename, unlink } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { deepFreeze, persistJsonAsync } from './atomic.ts'
import { mapLimit } from '../shared/async.ts'
import { summarize } from './task-derive.ts'
import type { CastboardPaths } from './paths.ts'
import {
  LEDGER_SCHEMA_VERSION,
  emptyLedger,
  pruneExecutions,
  type BoardSettings,
  type TaskLedger,
  type TaskRecord,
  type TaskSummary,
} from '../model.ts'
import { asBoardSettings, isBacklogStageTask, isPlausibleTaskRecord } from '../rules.ts'
import { normalizeDetailFields, type DetailMigration } from './task-normalize.ts'

export interface LedgerChange {
  revision: number
  tasks: readonly TaskRecord[]
  kind:
    | 'task-created'
    | 'task-updated'
    | 'task-moved'
    | 'task-deleted'
    | 'comment-added'
    | 'execution-recorded'
    | 'settings-updated'
    | 'ledger-replaced'
}

export interface TaskStoreOptions {
  /** Storage directory; the index and `tasks/` live under it. */
  dir?: string
  /** Alternative to `dir`; its `root` is used. */
  paths?: CastboardPaths
  /**
   * A single-file ledger to import once, when neither the index nor `tasks/` exists.
   * Omitted means no import.
   */
  previousLedgerFile?: string
  /**
   * Write permission for this process, defaulting to always.
   *
   * With several processes on one storage directory only the lease owner may write. This
   * gate also covers the self-repair writes during load; without it a read-only process
   * could rewrite the full index and erase the owner's changes.
   */
  canWrite?: () => boolean
  /** Clock injection for backup names and tests. */
  now?: () => number
}

const INDEX_FILE = 'castboard-task.json'

/** Index name used by the alternate single-file layout; reading it triggers a rename. */
const PREVIOUS_INDEX_FILE = 'taskboard.json'

// Four in flight leaves room in libuv's small thread pool.
const WRITE_CONCURRENCY = 4
const READ_CONCURRENCY = 4

/** Recognizable by name so the route layer can answer with a read-only error. */
export class ReadOnlyError extends Error {
  constructor() {
    super('castboard ledger is read-only in this host (another dsh web owns the storage lease)')
    this.name = 'ReadOnlyError'
  }
}

function note(level: 'info' | 'warn' | 'error', event: string, detail: string): void {
  eventLog(level, event, detail)
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Every write goes through {@link mutate}: serial queue, atomic persistence, frozen copies. */
export class TaskStore {
  private readonly rootDir: string
  private readonly taskIndexPath: string
  private readonly legacyIndexPath: string
  private readonly taskDirectory: string
  private readonly legacyLedgerPath: string | undefined
  private readonly writeAllowed: () => boolean
  private readonly clockNow: () => number
  private currentLedger: TaskLedger = emptyLedger()
  /** Mirrors `tasks` in the index file and is updated incrementally. */
  private summaryIndex: TaskSummary[] = []
  /**
   * Backlog records found during load, excluded from the ledger and index.
   *
   * The issue migration reads them, then calls {@link dropArchivedDetails}.
   */
  private archivedBacklogItems: TaskRecord[] = []
  private readonly changeListeners = new Set<(change: LedgerChange) => void>()
  private writeChain: Promise<unknown> = Promise.resolve()
  private loadingTask: Promise<void> | undefined
  private hydrated = false

  constructor(options: TaskStoreOptions) {
    const dir = options.dir ?? options.paths?.root
    if (dir === undefined) throw new Error('TaskStore requires a dir or a paths object')
    this.rootDir = dir
    this.taskIndexPath = join(dir, INDEX_FILE)
    this.legacyIndexPath = join(dir, PREVIOUS_INDEX_FILE)
    this.taskDirectory = join(dir, 'tasks')
    this.legacyLedgerPath = options.previousLedgerFile
    this.writeAllowed = options.canWrite ?? (() => true)
    this.clockNow = options.now ?? (() => Date.now())
  }

  writable(): boolean {
    try {
      return this.writeAllowed()
    } catch {
      // If the predicate itself fails, refuse the write; overwriting the owner's ledger is
      // worse than rejecting one operation.
      return false
    }
  }

  /**
   * Load once, deduplicating concurrent callers.
   *
   * Preload, `/state`, export, backup, and the first `mutate` can all race here. Without
   * deduplication two loads would each build a ledger and overwrite `this.currentLedger`; the
   * slower one could install a snapshot from before a committed mutate, and the next write
   * would put that stale state back on disk.
   */
  async load(): Promise<void> {
    if (this.hydrated) return
    this.loadingTask ??= this.loadFromDisk().finally(() => { this.loadingTask = undefined })
    await this.loadingTask
  }

  /**
   * Read-only hosts use this to notice the owner's writes.
   *
   * The signal is the on-disk index revision. Equal to memory, or unreadable, means nothing
   * to do. Newer than memory triggers a reload. The owner returns false because its memory
   * is authoritative.
   */
  async reloadIfChanged(): Promise<boolean> {
    if (this.writable()) return false
    await this.load()
    const onDisk = await this.readIndexRevision()
    if (onDisk === undefined || onDisk <= this.currentLedger.revision) return false
    await this.reloadFromDisk()
    note('info', 'readonly-ledger-reloaded', `picked up ledger revision ${String(onDisk)} from disk`)
    return true
  }

  /**
   * Unconditional reload, used when a secondary becomes owner.
   *
   * Memory may be arbitrarily stale at that point, and mutating from it would overwrite
   * another process's changes with a stale ledger.
   */
  async reloadFromDisk(): Promise<void> {
    await this.load()
    this.hydrated = false
    this.loadingTask = undefined
    await this.load()
  }

  private async readIndexRevision(): Promise<number | undefined> {
    try {
      const parsed = JSON.parse(await readFile(this.taskIndexPath, 'utf8')) as { revision?: unknown }
      return typeof parsed.revision === 'number' && Number.isFinite(parsed.revision) ? parsed.revision : undefined
    } catch {
      return undefined
    }
  }

  /** A damaged ledger must not prevent host startup; the worst case is an empty ledger. */
  private async loadFromDisk(): Promise<void> {
    if (this.hydrated) return
    try {
      await this.loadLedgerData()
    } catch (error) {
      note('error', 'task-ledger-load-failed', errorText(error))
      this.hydrated = true
    }
  }

  /**
   * Read the index, then each detail under `tasks/`.
   *
   * Missing index or directory means an empty ledger, with a possible import from a
   * single-file ledger. A damaged index is quarantined and the index is rebuilt from
   * `tasks/`.
   */
  private async loadLedgerData(): Promise<void> {
    const tasks: TaskRecord[] = []
    /** Backlog records are not loaded into the ledger; the issue migration consumes them. */
    const archived: TaskRecord[] = []
    let revision = 0
    let indexWasBad = false
    /** Whether this batch came from a single-file import, which requires writing details. */
    let migrated = false
    /** Whether the index came from the alternate file name and must be renamed. */
    let indexFromPreviousFile = false
    let settings: BoardSettings | undefined

    // Index provides revision and settings.
    let indexText: string | undefined
    let indexSource: string | undefined
    for (const file of [this.taskIndexPath, this.legacyIndexPath]) {
      try {
        indexText = await readFile(file, 'utf8')
        indexSource = file
        if (file === this.legacyIndexPath) indexFromPreviousFile = true
        break
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          await this.quarantineFile(file)
          note('warn', 'index-rebuild', `${file} unreadable; rebuilding from tasks/`)
          indexWasBad = true
        }
      }
    }
    if (indexText !== undefined) {
      try {
        const parsed = JSON.parse(indexText) as { revision?: unknown; settings?: unknown }
        if (typeof parsed.revision === 'number' && Number.isFinite(parsed.revision)) revision = parsed.revision
        if (parsed.settings !== undefined) {
          try {
            settings = asBoardSettings(parsed.settings)
          } catch {
            note('warn', 'settings-dropped', 'invalid board settings on load')
          }
        }
      } catch {
        // The file exists but is not JSON: quarantine it and rebuild from tasks/.
        if (indexSource !== undefined) await this.quarantineFile(indexSource)
        note('warn', 'index-rebuild', `${indexSource ?? INDEX_FILE} unreadable; rebuilding from tasks/`)
        indexWasBad = true
      }
    }

    // The details are the truth.
    let names: string[] = []
    try {
      names = (await readdir(this.taskDirectory)).filter(name => name.endsWith('.json'))
    } catch {
      /* Missing directory means an empty ledger */
    }

    const entries = await mapLimit(names, READ_CONCURRENCY, async (name) => {
      try {
        const parsed = JSON.parse(await readFile(join(this.taskDirectory, name), 'utf8')) as unknown
        if (isPlausibleTaskRecord(parsed)) return { kind: 'task' as const, record: parsed as unknown as TaskRecord }
        // A backlog record is data waiting to migrate, not corruption; it goes to the issue
        // ledger instead.
        if (isBacklogStageTask(parsed)) return { kind: 'archived' as const, record: parsed as unknown as TaskRecord }
        note('warn', 'detail-implausible', name)
        return undefined
      } catch {
        note('warn', 'detail-unreadable', name)
        return undefined
      }
    })
    for (const entry of entries) {
      if (entry === undefined) continue
      if (entry.kind === 'task') tasks.push(entry.record)
      else archived.push(entry.record)
    }

    // No index and no details, but a single-file ledger is still around: import it.
    if (tasks.length === 0 && revision === 0 && this.legacyLedgerPath !== undefined) {
      const previousRevision = await this.importLegacyLedger(tasks, archived)
      if (tasks.length > 0) {
        // Keep the original revision; a layout change must not move it backwards.
        revision = previousRevision
        indexWasBad = true
        migrated = true
        note('info', 'single-file-ledger-imported', `imported ${String(tasks.length)} task(s)`)
      }
    }

    // An agent-held in_progress card records its holder in `updatedBy`. Making that an
    // explicit claim keeps a later user edit from erasing the holder, since `updatedBy` is
    // audit information only.
    for (const task of tasks) {
      if (task.status === 'in_progress' && task.claimedBy === undefined
        && task.updatedBy?.kind === 'agent' && typeof task.updatedBy.sessionId === 'string') {
        task.claimedBy = task.updatedBy.sessionId
        task.claimedAt = task.updatedAt
      }
    }

    // Comments now live in their own jsonl files; any embedded array is obsolete.
    let stripped = 0
    for (const task of tasks) {
      const record = task as unknown as Record<string, unknown>
      if ('comments' in record) {
        delete record.comments
        stripped += 1
      }
    }
    if (stripped > 0) note('info', 'comments-field-dropped', `dropped comments[] from ${String(stripped)} task(s)`)

    const detailMigration = normalizeDetailFields(tasks)
    normalizeDetailFields(archived)

    this.currentLedger = {
      schemaVersion: LEDGER_SCHEMA_VERSION,
      revision,
      tasks,
      ...(settings !== undefined ? { settings } : {}),
    }
    this.summaryIndex = Object.freeze(tasks.map(summarize)) as TaskSummary[]
    this.archivedBacklogItems = archived
    this.hydrated = true

    if (detailMigration.filled > 0 || detailMigration.cleaned > 0 || detailMigration.skipped > 0) {
      note(
        'info',
        'detail-fields-normalized',
        `filled ${String(detailMigration.filled)}, cleaned ${String(detailMigration.cleaned)}, skipped ${String(detailMigration.skipped)}`,
      )
    }

    // Persist the normalized details now. Leaving them only in memory would redo this on
    // every start, and a read-only host must not rewrite files that belong to the owner.
    if (detailMigration.touched.length > 0 && this.writable()) {
      try {
        await this.persistDetails(detailMigration.touched, [])
        note('info', 'detail-fields-persisted', `rewrote ${String(detailMigration.touched.length)} detail file(s)`)
      } catch (error) {
        // Memory already has the new shape, so this run is unaffected; retry next start.
        note('warn', 'detail-fields-persist-failed', errorText(error))
      }
    }

    // Rebuild a damaged or newly imported index so disk never lacks one.
    if (indexWasBad && this.summaryIndex.length > 0 && this.writable()) {
      try {
        // Imported tasks exist only in memory. An index-only write would leave summaries on
        // disk with no corresponding details, and every task would disappear on restart.
        if (migrated) await this.persistDetails(this.currentLedger.tasks, [])
        await this.writeLedgerIndex(this.currentLedger)
      } catch (error) {
        note('error', 'index-rebuild-failed', errorText(error))
      }
    }

    // The index was read from the alternate name, so write it under the current one and
    // remove the extra file rather than leaving both behind.
    if (indexFromPreviousFile) {
      if (!this.writable()) {
        note('warn', 'index-rename-deferred', `${PREVIOUS_INDEX_FILE} → ${INDEX_FILE} deferred (read-only host)`)
      } else {
        try {
          await this.writeLedgerIndex(this.currentLedger)
          await unlink(this.legacyIndexPath).catch(() => { /* already gone */ })
          note('info', 'index-renamed', `${PREVIOUS_INDEX_FILE} → ${INDEX_FILE}`)
        } catch (error) {
          note('error', 'index-rename-failed', errorText(error))
        }
      }
    }

    try {
      await this.pruneArchivedArtifacts(migrated)
    } catch (error) {
      note('warn', 'archived-cleanup-failed', errorText(error))
    }
  }

  /**
   * Remove leftovers from the single-file layout.
   *
   * The single-file ledger is deleted only after a successful import, since it may otherwise
   * be the only copy. The alternate index, quarantine copies, and pre-import backups are all
   * derived and safe to drop. Read-only hosts skip this entirely, and an unlink that fails
   * is ignored.
   *
   * @param migratedLedger - Whether the single-file records reached `tasks/`.
   */
  private async pruneArchivedArtifacts(migratedLedger: boolean): Promise<void> {
    if (!this.writable()) return
    const removed: string[] = []
    const remove = async (file: string): Promise<void> => {
      try {
        await unlink(file)
        removed.push(file)
      } catch {
        /* Gone, locked, or not ours: leave it */
      }
    }
    if (migratedLedger && this.legacyLedgerPath !== undefined) await remove(this.legacyLedgerPath)
    await remove(this.legacyIndexPath)
    let names: string[] = []
    try {
      names = await readdir(this.rootDir)
    } catch {
      return
    }
    const prefixes = [
      `${INDEX_FILE}.corrupt-`,
      `${INDEX_FILE}.backup-`,
      `${PREVIOUS_INDEX_FILE}.corrupt-`,
      `${PREVIOUS_INDEX_FILE}.backup-`,
    ]
    for (const name of names) {
      if (!prefixes.some(prefix => name.startsWith(prefix))) continue
      await remove(join(this.rootDir, name))
    }
    if (removed.length > 0) {
      note(
        'info',
        'archived-artifacts-removed',
        `removed ${String(removed.length)} stale file(s): ${removed.map(file => basename(file)).join(', ')}`,
      )
    }
  }

  /** Import one single-file ledger, returning its revision to keep revision monotonic. */
  private async importLegacyLedger(tasks: TaskRecord[], archived: TaskRecord[]): Promise<number> {
    if (this.legacyLedgerPath === undefined) return 1
    try {
      const parsed = JSON.parse(await readFile(this.legacyLedgerPath, 'utf8')) as { revision?: unknown; tasks?: unknown }
      if (!Array.isArray(parsed.tasks)) return 1
      for (const entry of parsed.tasks) {
        if (isPlausibleTaskRecord(entry)) tasks.push(entry as unknown as TaskRecord)
        else if (isBacklogStageTask(entry)) archived.push(entry as unknown as TaskRecord)
      }
      return typeof parsed.revision === 'number' && Number.isFinite(parsed.revision) ? parsed.revision : 1
    } catch {
      return 1
    }
  }

  /** Keep the bad file for inspection and rebuild from details afterwards. */
  private async quarantineFile(file: string): Promise<void> {
    try {
      await rename(file, `${file}.corrupt-${String(Date.now())}`)
    } catch {
      /* best effort */
    }
  }

  /**
   * Backlog records collected during load.
   *
   * The issue migration only reads them, so the copy is deep-frozen; afterwards it calls
   * {@link dropArchivedDetails} and {@link flushIndex}.
   */
  archivedBacklogRecords(): readonly TaskRecord[] {
    return deepFreeze(structuredClone(this.archivedBacklogItems))
  }

  /**
   * Delete detail files for ids that are not in the ledger.
   *
   * These ids never belonged to `this.currentLedger`, so the difference computation in
   * {@link mutate} cannot find them; they have to be listed explicitly.
   */
  async dropArchivedDetails(ids: readonly string[]): Promise<void> {
    await mapLimit(ids, WRITE_CONCURRENCY, id =>
      unlink(this.detailFileFor(id)).catch(() => { /* already gone */ }))
    const dropped = new Set(ids)
    this.archivedBacklogItems = this.archivedBacklogItems.filter(task => !dropped.has(task.id))
  }

  /**
   * Rewrite the index from memory without changing the revision or the ledger.
   *
   * Loading can drop records; without this the index would keep serving their summaries
   * until the next real write.
   */
  async flushIndex(): Promise<void> {
    await this.load()
    try {
      await this.writeLedgerIndex(this.currentLedger)
    } catch (error) {
      note('error', 'index-flush-failed', errorText(error))
    }
  }

  revision(): number {
    return this.currentLedger.revision
  }

  /** Frozen, read-only summaries; `GET /state` sends these instead of details. */
  summaries(): readonly TaskSummary[] {
    return this.summaryIndex
  }

  /**
   * Legacy `settings` key from `castboard-task.json`.
   *
   * Only `SettingsStore`'s one-time migration reads this; the live value is
   * `castboard.settings.yaml`. Not written back, so it disappears on the next task write.
   */
  settings(): TaskLedger['settings'] {
    return this.currentLedger.settings
  }

  /**
   * A deep-frozen clone. Mutating it throws in strict mode instead of silently bypassing
   * revision bookkeeping and persistence.
   */
  snapshot(): TaskLedger {
    return deepFreeze(structuredClone(this.currentLedger))
  }

  get(id: string): TaskRecord | undefined {
    const task = this.currentLedger.tasks.find(candidate => candidate.id === id)
    return task === undefined ? undefined : deepFreeze(structuredClone(task))
  }

  /**
   * Which card owns this execution session.
   *
   * The wake-up rule allows only castboard-owned sessions to be woken. Reading just the two
   * relevant fields avoids cloning the whole ledger on this path.
   */
  taskIdOfSession(sessionId: string): string | undefined {
    if (sessionId === '') return undefined
    for (const task of this.currentLedger.tasks) {
      if (task.trashedAt !== undefined) continue
      if (task.claimedBy === sessionId) return task.id
      for (let index = task.executions.length - 1; index >= 0; index -= 1) {
        if (task.executions[index]?.sessionId === sessionId) return task.id
      }
    }
    return undefined
  }

  subscribe(fn: (change: LedgerChange) => void): () => void {
    this.changeListeners.add(fn)
    return () => { this.changeListeners.delete(fn) }
  }

  /**
   * A timestamped full copy under `backups/`, used as a safety net before an import.
   *
   * It lives in a subdirectory on purpose: `pruneArchivedArtifacts` deletes files that
   * start with `<index>.backup-` (its own pre-import copies), so a user backup written
   * beside the index would not survive the next start.
   */
  async backup(): Promise<string> {
    await this.load()
    const dir = join(this.rootDir, 'backups')
    await mkdir(dir, { recursive: true })
    const target = join(dir, `${basename(this.taskIndexPath)}.backup-${String(this.clockNow())}`)
    await persistJsonAsync(target, this.currentLedger)
    return target
  }

  /**
   * Run one change on the serial queue.
   *
   * The mutator works on a structural clone and returning `undefined` abandons the write:
   * nothing is persisted and the revision stays put.
   *
   * Order, which must not be inverted:
   * 1. write details for changed tasks;
   * 2. delete details for tasks that disappeared;
   * 3. rewrite the index;
   * 4. swap memory and notify subscribers.
   */
  async mutate(
    kind: LedgerChange['kind'],
    mutator: (ledger: TaskLedger) => TaskRecord[] | undefined,
  ): Promise<{ ledger: TaskLedger; changed: readonly TaskRecord[] }> {
    const run = async (): Promise<{ ledger: TaskLedger; changed: readonly TaskRecord[] }> => {
      await this.load()
      if (!this.writable()) throw new ReadOnlyError()

      const draft: TaskLedger = structuredClone(this.currentLedger)
      const changed = mutator(draft)
      if (changed === undefined) {
        // Even an abandoned write returns a frozen clone; events never expose internals.
        return { ledger: deepFreeze(structuredClone(this.currentLedger)), changed: [] }
      }

      // Re-apply the retention cap on every commit so execution history stays bounded.
      for (const task of changed) pruneExecutions(task)
      draft.revision += 1

      const before = new Set(this.currentLedger.tasks.map(task => task.id))
      const after = new Set(draft.tasks.map(task => task.id))
      const removed = [...before].filter(id => !after.has(id))
      const full = kind === 'ledger-replaced'

      await this.persistDetails(full ? draft.tasks : changed, removed)
      const nextIndex = await this.persistIndexDocument(draft, changed, removed, full)

      // The ledger and the index swap in one synchronous block. With a resume point
      // between them, polling could observe new summaries with a stale revision and keep
      // reporting "unchanged".
      this.currentLedger = draft
      this.summaryIndex = Object.freeze(nextIndex) as TaskSummary[]

      const frozenChanged = changed.map(task => deepFreeze(structuredClone(task)))
      const change: LedgerChange = { revision: draft.revision, tasks: frozenChanged, kind }
      for (const fn of this.changeListeners) {
        try {
          fn(change)
        } catch {
          /* A failing subscriber must not fail the write */
        }
      }
      return { ledger: deepFreeze(structuredClone(draft)), changed: frozenChanged }
    }
    const result = (this.writeChain = this.writeChain.then(run, run)) as ReturnType<typeof run>
    return result
  }

  /** Read after all queued changes, without mutating anything. */
  async read<T>(fn: (ledger: TaskLedger) => T): Promise<T> {
    const run = async (): Promise<T> => {
      await this.load()
      return fn(deepFreeze(structuredClone(this.currentLedger)))
    }
    const result = (this.writeChain = this.writeChain.then(run, run)) as Promise<T>
    return result
  }

  /**
   * Write changed details and delete vanishing ones.
   *
   * The concurrency cap matters for bulk imports, where serial fsync per task is far too
   * slow.
   */
  private async persistDetails(tasks: readonly TaskRecord[], removed: readonly string[]): Promise<void> {
    // A purged task can still appear in `changed` — its mutator returns the record it removed.
    // Persisting it first would recreate the very file we are about to unlink, and on Windows a
    // failed unlink (Defender/indexer holding the fresh file) is easy, leaving a deleted card to
    // be read back on the next start.
    const removedIds = new Set(removed)
    const written = tasks.filter(task => !removedIds.has(task.id))
    await mapLimit(written, WRITE_CONCURRENCY, task => persistJsonAsync(this.detailFileFor(task.id), task))
    await mapLimit(removed, WRITE_CONCURRENCY, async id => {
      try {
        await unlink(this.detailFileFor(id))
      } catch (error) {
        // ENOENT is the normal case; anything else means the card may come back, so say so.
        if ((error as { code?: unknown }).code !== 'ENOENT') {
          note('warn', 'task-detail-unlink-failed', `${id}: ${(error as Error).message}`)
        }
      }
    })
  }

  /**
   * Rebuild the affected summaries and rewrite the index.
   *
   * The in-memory index is replaced only after the write succeeds; replacing it first would
   * leave memory, the ledger, and disk inconsistent if the write failed. The new index is
   * returned so {@link mutate} can install it together with the ledger.
   */
  private async persistIndexDocument(
    draft: TaskLedger,
    changed: readonly TaskRecord[],
    removed: readonly string[],
    full: boolean,
  ): Promise<TaskSummary[]> {
    let next: TaskSummary[]
    if (full) {
      next = draft.tasks.map(summarize)
    } else {
      const removedSet = new Set(removed)
      const touched = new Map(changed.map(task => [task.id, task]))
      next = []
      for (const summary of this.summaryIndex) {
        if (removedSet.has(summary.id)) continue
        const replacement = touched.get(summary.id)
        next.push(replacement === undefined ? summary : summarize(replacement))
      }
      const known = new Set(this.summaryIndex.map(summary => summary.id))
      for (const task of changed) {
        if (!known.has(task.id) && !removedSet.has(task.id)) next.push(summarize(task))
      }
    }
    await this.writeLedgerIndex(draft, next)
    return next
  }

  private async writeLedgerIndex(draft: TaskLedger, tasks: readonly TaskSummary[] = this.summaryIndex): Promise<void> {
    // `settings` is deliberately not written: it moved to `castboard.settings.yaml`, and a
    // stale copy here would resurrect old values after a downgrade. A legacy key read at
    // load time therefore disappears on the next task write.
    await persistJsonAsync(this.taskIndexPath, {
      schemaVersion: LEDGER_SCHEMA_VERSION,
      revision: draft.revision,
      tasks,
    })
  }

  private detailFileFor(id: string): string {
    return join(this.taskDirectory, `${id}.json`)
  }
}
