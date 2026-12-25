/**
 * Weekly NDJSON journal: one file per ISO week, bounded size, bounded retention, and a
 * batched asynchronous writer with a breaker on write failure.
 */

import { appendFile, readFile, writeFile } from 'node:fs/promises'
import { appendFileSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { weekStamp } from './time.ts'

const RETENTION_WEEKS = 4
const FILE_BUDGET_BYTES = 256 * 1024
const FLUSH_PERIOD_MS = 5_000
const FLUSH_BATCH_SIZE = 50

const WEEK_FILE_PATTERN = /^log-(\d{4})-(\d{2})-(\d{2})\.ndjson$/
const MS_PER_DAY = 24 * 60 * 60 * 1000
const MS_PER_WEEK = 7 * MS_PER_DAY

/**
 * Append-only sink for one plugin's weekly files.
 *
 * Calls to {@link record} are synchronous and never throw; disk writes are batched. A failed
 * write puts the batch back and permanently disables persistence for this instance, so a broken
 * filesystem cannot cause an endless retry loop.
 */
export class WeeklyJournal {
  private activeWeek = ''
  private activeFile = ''
  private fileBytes = 0
  private accepting = true
  private draining = false
  private finished = false
  private timer: ReturnType<typeof setInterval> | null = null
  private readonly queued: string[] = []
  private readonly directory: string

  constructor(directory: string) {
    this.directory = directory
  }

  /** Create the active week's file and schedule periodic flushes. */
  start(): void {
    if (!this.accepting) return
    this.alignWeek()
    if (this.accepting) {
      this.timer = setInterval(() => {
        void this.drain()
      }, FLUSH_PERIOD_MS)
      this.timer.unref?.()
    }
  }

  /** Queue one serialized entry; switches week first and flushes early once a batch is ready. */
  record(line: string): void {
    if (!this.accepting) return
    this.alignWeek()
    if (!this.accepting || this.activeFile === '') return
    this.queued.push(line)
    if (this.queued.length >= FLUSH_BATCH_SIZE) void this.drain()
  }

  /** Flush queued entries. Never rejects. */
  async flush(): Promise<void> {
    await this.drain()
  }

  /** All lines in the active file, followed by lines still queued in memory. */
  recentLines(): string[] {
    const collected: string[] = []
    if (this.activeFile !== '') {
      try {
        const text = readFileSync(this.activeFile, 'utf8')
        for (const line of text.split('\n')) {
          if (line !== '') collected.push(line)
        }
      } catch {
        // The file may not exist yet; in-memory lines are still returned.
      }
    }
    for (const line of this.queued) collected.push(line)
    return collected
  }

  /** Stop the timer, make one synchronous best-effort flush, and refuse later writes. Idempotent. */
  dispose(): void {
    if (this.finished) return
    this.finished = true
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
    // Finalization is synchronous on purpose: an async flush often loses the race with process or
    // test shutdown and drops the last batch.
    if (this.accepting && this.queued.length > 0 && this.activeFile !== '') {
      try {
        const batch = this.queued.splice(0, this.queued.length)
        const payload = `${batch.join('\n')}\n`
        appendFileSync(this.activeFile, payload, 'utf8')
        this.fileBytes += payload.length
      } catch {
        this.queued.length = 0
      }
    }
    // Nothing may be written after dispose, even if the collected logger keeps receiving events.
    this.accepting = false
    void this.drain()
  }

  private alignWeek(): void {
    if (!this.accepting) return
    try {
      const stamp = weekStamp(new Date())
      if (stamp === this.activeWeek && this.activeFile !== '') return
      mkdirSync(this.directory, { recursive: true })
      this.activeWeek = stamp
      this.activeFile = join(this.directory, `log-${stamp}.ndjson`)
      try {
        this.fileBytes = statSync(this.activeFile).size
      } catch {
        this.fileBytes = 0
      }
      this.pruneExpiredWeeks()
    } catch {
      this.accepting = false
    }
  }

  private pruneExpiredWeeks(): void {
    try {
      const cutoff = Date.now() - RETENTION_WEEKS * MS_PER_WEEK
      for (const name of readdirSync(this.directory)) {
        const matched = WEEK_FILE_PATTERN.exec(name)
        const year = matched?.[1]
        const month = matched?.[2]
        const day = matched?.[3]
        if (year === undefined || month === undefined || day === undefined) continue
        const at = new Date(Number(year), Number(month) - 1, Number(day)).getTime()
        if (Number.isNaN(at) || at >= cutoff) continue
        try {
          unlinkSync(join(this.directory, name))
        } catch {
          // One undeletable old file must not stop the rest of the sweep.
        }
      }
    } catch {
      // Retention is best-effort.
    }
  }

  private async compactActiveFile(): Promise<void> {
    const target = Math.floor(FILE_BUDGET_BYTES / 2)
    const text = await readFile(this.activeFile, 'utf8')
    if (text.length <= FILE_BUDGET_BYTES) return
    // Keep whole lines from the tail: slicing at a byte offset could split the first kept line
    // and leave malformed NDJSON.
    const lines = text.split('\n')
    const kept: string[] = []
    let bytes = 0
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const line = lines[index] ?? ''
      const size = line.length + 1
      if (bytes + size > target && kept.length > 0) break
      kept.unshift(line)
      bytes += size
    }
    const trimmed = kept.join('\n')
    await writeFile(this.activeFile, trimmed.endsWith('\n') ? trimmed : `${trimmed}\n`, 'utf8')
    this.fileBytes = trimmed.length + 1
  }

  private async drain(): Promise<void> {
    if (!this.accepting || this.draining || this.queued.length === 0 || this.activeFile === '') return
    this.draining = true
    const batch = this.queued.splice(0, this.queued.length)
    try {
      const payload = `${batch.join('\n')}\n`
      await appendFile(this.activeFile, payload, 'utf8')
      this.fileBytes += payload.length
      if (this.fileBytes > FILE_BUDGET_BYTES) await this.compactActiveFile()
    } catch {
      // Requeue everything so nothing is lost, then trip the breaker.
      this.queued.unshift(...batch)
      this.accepting = false
    } finally {
      this.draining = false
    }
  }
}
