/**
 * Diagnostic event-log Service Definition.
 *
 * @module @meiyukichan/dsh-magica-spellbook-contract/event-log
 */

import { Service, type Context } from '@deepseek-ai/cordis'

/** Severity levels accepted by the diagnostic event logger. */
export type LogLevel = 'info' | 'warn' | 'error'

/** One plugin's diagnostic logger. */
export interface EventLogger {
  /** Record one event (in-memory ring buffer + batched persistent write). */
  logEvent(level: LogLevel, event: string, detail: string): void
  /** Build a user-facing bug report from the in-memory and persistent logs. */
  exportLogs(header: Record<string, string>, snapshot?: string[], priorSessions?: string[]): string
  /** Read the latest persisted lines, including lines still pending in memory. */
  readPersistentLog(maxLines?: number): string[]
  /** Flush pending lines to disk. */
  flush(): Promise<void>
  /** Stop timers and release this logger. Idempotent. */
  dispose(): void
}

/** Options for creating one per-plugin logger. */
export interface EventLogOptions {
  /** Explicit log root; defaults to the toolkit's `<dshHome>/logs/<pluginName>`. */
  rootDir?: string
}

/**
 * Diagnostic log service (`ctx.magicaEventLog`).
 *
 * This is separate from the Cordis console logger and from any business event
 * bus: it owns the user-facing NDJSON diagnostic log and the bug-report
 * exporter.
 */
export abstract class EventLogService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'magicaEventLog')
  }

  /** Source-compatible factory name/signature kept as a service method. */
  abstract createEventLogger(pluginName: string, rootDir?: string): EventLogger
  /** Options-object variant intended for new call sites. */
  abstract create(pluginName: string, options?: EventLogOptions): EventLogger
  /** Redact one log/detail string with the diagnostic logger's redaction rules. */
  abstract sanitize(text: string): string
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    magicaEventLog: EventLogService
  }
}
