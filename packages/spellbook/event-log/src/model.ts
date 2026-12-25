/**
 * Shared value model for the diagnostic log.
 *
 * Kept separate from the logger implementation so storage, redaction, and report
 * composition can agree on the shapes without importing each other.
 */

/** Severity accepted by the diagnostic log; `debug` is intentionally absent. */
export type LogLevel = 'info' | 'warn' | 'error'

/** One record held in the in-memory ring. */
export interface JournalEntry {
  at: string
  level: LogLevel
  event: string
  detail: string
}

/** Handle to one plugin's diagnostic log. */
export interface EventLogger {
  /** Record an event synchronously into memory and the outbox (writes flush asynchronously once 50 lines are waiting). */
  logEvent(level: LogLevel, event: string, detail: string): void
  /** Render a plain-text bug report from the buffered and persisted lines. */
  exportLogs(header: Record<string, string>, snapshot?: string[], priorSessions?: string[]): string
  /** Read the most recent lines from this week's NDJSON file plus lines still waiting in memory. */
  readPersistentLog(maxLines?: number): string[]
  /** Push queued lines to disk; the returned promise never rejects. */
  flush(): Promise<void>
  /** Cancel the timer and make one best-effort synchronous flush; memory stays readable afterwards. */
  dispose(): void
}
