/**
 * Diagnostic logging seam. The plugin injects the event-log service; direct
 * SDK use falls back to console with no files or process-level state.
 */

/** Structurally compatible with the event-log service. */
export type LogLevel = 'info' | 'warn' | 'error'

export interface EventLogger {
  logEvent(level: LogLevel, event: string, detail: string): void
  exportLogs(header: Record<string, string>, snapshot?: string[], priorSessions?: string[]): string
  readPersistentLog(maxLines?: number): string[]
  flush(): Promise<void>
  dispose(): void
}

/** Structurally equivalent to the event-log logger (the host passes its own instance). */
export type CastboardEventLoggerLike = Pick<EventLogger, 'logEvent'>

/** Currently active logger (`null` = console fallback). */
let current: CastboardEventLoggerLike | null = null

/** Fallback for direct SDK use outside a Cordis host: no files, no process state. */
const fallback: EventLogger = {
  logEvent(level, event, detail) {
    if (level === 'info' || process.env['DSH_TEAMWORK_NO_LOG'] === '1') return
    const sink = level === 'error' ? console.error : console.warn
    sink(`[dsh-magica-teamwork] ${event}: ${detail}`)
  },
  exportLogs: () => '',
  readPersistentLog: () => [],
  flush: async () => undefined,
  dispose: () => undefined,
}

/** Inject / clear the logger (the host calls it once in `apply`; pass `null` on disposal). */
export function setCastboardLogger(logger: CastboardEventLoggerLike | null): void {
  current = logger
}

/** Whether a logger has been injected (tests / diagnostics). */
export function hasCastboardLogger(): boolean {
  return current !== null
}

/** Write one event; never throws. */
export function castboardLog(level: LogLevel, event: string, detail: string): void {
  try {
    if (current !== null) {
      current.logEvent(level, event, detail)
      return
    }
    if (process.env['DSH_TEAMWORK_NO_LOG'] === '1') return
    fallback.logEvent(level, event, detail)
  } catch {
    /* Logging is diagnostics, not business: never rethrow failures */
  }
}
