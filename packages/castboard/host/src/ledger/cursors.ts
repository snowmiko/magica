/**
 * Two cursors with different durability requirements.
 *
 * `comment-cursor.json` tracks the last pulled comment id. It can be flushed lazily (every
 * 30s or on exit): after a restart the poller re-pulls one window and deduplicates by
 * comment id, so pulling a little extra costs one request.
 *
 * `comment-publish-cursor.json` tracks per-anchor publish watermarks and uploaded files. It
 * must be written immediately: it is the only record that "this already reached the cloud",
 * and losing it would send the same comment twice.
 *
 * @module dsh-magica-castboard/host/ledger/cursors
 */
import { eventLog } from '../shared/event-log.ts'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { persistJson } from './atomic.ts'

const PULL_CURSOR_FILE = 'comment-cursor.json'
const PUBLISH_CURSOR_FILE = 'comment-publish-cursor.json'

export const PULL_FLUSH_INTERVAL_MS = 30_000

function logWarning(event: string, detail: unknown): void {
  eventLog('warn', event, String(detail))
}

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// A cursor file is disposable state, so unreadable or missing files are not errors.
async function readJsonIfReadable(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as unknown
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      logWarning('cursor-unreadable', `${file}: ${errorDetail(error)}`)
    }
    return undefined
  }
}

/**
 * Pull position: how far the comment table has been consumed on this machine.
 *
 * During normal polling it only moves forward; on failure the caller leaves it alone and the
 * next tick re-pulls the same range, with jsonl id deduplication handling the overlap.
 * At startup it may be lowered once by {@link alignTo} when a data migration left it ahead of
 * the cloud's current maximum.
 */
export class PullCursorStore {
  private readonly path: string
  private lastCommentId = 0
  private dirty = false
  private loaded = false
  private loading: Promise<void> | undefined
  private flushTimer: ReturnType<typeof setTimeout> | undefined
  private inFlightWrite: Promise<void> | undefined

  constructor(dir: string) {
    this.path = join(dir, PULL_CURSOR_FILE)
  }

  async load(): Promise<void> {
    if (this.loaded) return
    this.loading ??= this.loadFromDisk().finally(() => { this.loading = undefined })
    await this.loading
  }

  /** 0 means nothing has been pulled yet. */
  current(): number {
    return this.lastCommentId
  }

  advance(id: number): void {
    if (!Number.isFinite(id) || id <= this.lastCommentId) return
    this.lastCommentId = id
    this.dirty = true
    this.scheduleFlush()
  }

  /**
   * Align the local position with the cloud's current maximum comment id.
   *
   * Data migration can leave this watermark above the server's current id; a pull would then
   * start past every new row and never pick them up. Only lower it — a missing cursor starts at
   * 0 and is allowed to replay the table, so raising it would skip unseen comments.
   */
  async alignTo(latest: number): Promise<void> {
    if (!Number.isFinite(latest) || latest < 0) return
    await this.load()
    const cloud = Math.floor(latest)
    if (this.lastCommentId <= cloud) return

    const previous = this.lastCommentId
    this.lastCommentId = cloud
    this.dirty = true
    eventLog('info', 'pull-cursor-aligned', `${previous} -> ${cloud}`)

    // Persist immediately: a crash after lowering must not resurrect the stale high watermark.
    await this.flush()
    // A write that was already in flight captured the old value; flush once more for the correction.
    if (this.dirty) await this.flush()
  }

  /**
   * Failures are logged and the dirty flag stays set, so the next flush retries. A single
   * failed write must not pin the cursor at a stale value and force a large re-pull every
   * tick.
   */
  async flush(): Promise<void> {
    this.cancelFlush()
    if (!this.dirty) return
    // Share an in-flight write instead of letting two persists interleave.
    if (this.inFlightWrite !== undefined) return this.inFlightWrite
    const snapshot = this.lastCommentId
    const task = this.writePosition(snapshot).finally(() => { this.inFlightWrite = undefined })
    this.inFlightWrite = task
    return task
  }

  async dispose(): Promise<void> {
    await this.flush()
  }

  private async loadFromDisk(): Promise<void> {
    const stored = await readJsonIfReadable(this.path)
    const raw = isPlainObject(stored) ? stored.lastCommentId : undefined
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) this.lastCommentId = raw
    this.loaded = true
  }

  private scheduleFlush(): void {
    if (this.flushTimer !== undefined) return
    const timer = setTimeout(() => { void this.flush() }, PULL_FLUSH_INTERVAL_MS)
    timer.unref?.() // never keep the process alive just for a cursor flush
    this.flushTimer = timer
  }

  private cancelFlush(): void {
    if (this.flushTimer === undefined) return
    clearTimeout(this.flushTimer)
    this.flushTimer = undefined
  }

  private async writePosition(snapshot: number): Promise<void> {
    try {
      await persistJson(this.path, { lastCommentId: snapshot })
      // Advanced during the flush: stay dirty so the next pass writes the newer value.
      if (this.lastCommentId === snapshot) this.dirty = false
    } catch (error) {
      logWarning('cursor-flush-failed', `${this.path}: ${errorDetail(error)}`)
    }
  }
}

export interface PublishCursorFile {
  byAnchor: Record<string, string>
  uploadedFiles: Record<string, string>
}

/**
 * Publish position per anchor. The ordered comment log is the queue: `origin === 'local'`
 * comments after the watermark still need to go out.
 */
export class PublishCursorStore {
  private readonly path: string
  private state: PublishCursorFile = { byAnchor: {}, uploadedFiles: {} }
  private loaded = false
  private loading: Promise<void> | undefined
  // Serial writes keep concurrent `set*` calls from overwriting each other.
  private writeChain: Promise<unknown> = Promise.resolve()

  constructor(dir: string) {
    this.path = join(dir, PUBLISH_CURSOR_FILE)
  }

  async load(): Promise<void> {
    if (this.loaded) return
    this.loading ??= this.loadFromDisk().finally(() => { this.loading = undefined })
    await this.loading
  }

  lastPublished(anchorId: string): string | undefined {
    return this.state.byAnchor[anchorId]
  }

  uploadedFileId(path: string): string | undefined {
    return this.state.uploadedFiles[path]
  }

  snapshot(): PublishCursorFile {
    return {
      byAnchor: { ...this.state.byAnchor },
      uploadedFiles: { ...this.state.uploadedFiles },
    }
  }

  /**
   * Must be called only after the cloud acknowledged the comment; recording first would
   * count a failed send as delivered.
   */
  async setPublished(anchorId: string, commentId: string): Promise<void> {
    await this.queueWrite(state => { state.byAnchor[anchorId] = commentId })
  }

  async setUploadedFile(path: string, fileId: string): Promise<void> {
    await this.queueWrite(state => { state.uploadedFiles[path] = fileId })
  }

  private async loadFromDisk(): Promise<void> {
    const stored = await readJsonIfReadable(this.path)
    if (isPlainObject(stored)) {
      this.state = {
        byAnchor: sanitizeStringMap(stored.byAnchor),
        uploadedFiles: sanitizeStringMap(stored.uploadedFiles),
      }
    }
    this.loaded = true
  }

  /**
   * A failed write only loses a watermark, and at worst that re-sends one round; the cloud
   * deduplicates by `commentId`. A disk hiccup should not abort publishing.
   */
  private queueWrite(apply: (state: PublishCursorFile) => void): Promise<void> {
    const job = async (): Promise<void> => {
      await this.load()
      apply(this.state)
      try {
        await persistJson(this.path, this.state)
      } catch (error) {
        logWarning('publish-cursor-write-failed', `${this.path}: ${errorDetail(error)}`)
      }
    }
    const scheduled = this.writeChain.then(job, job)
    // The chain only tracks queue position; job() already swallows write errors.
    this.writeChain = scheduled.catch(() => undefined)
    return scheduled
  }
}

// Files on disk may have been hand-edited, so keep only usable string pairs.
function sanitizeStringMap(raw: unknown): Record<string, string> {
  if (!isPlainObject(raw)) return {}
  const kept: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (key === '') continue
    if (typeof value === 'string' && value !== '') kept[key] = value
  }
  return kept
}
