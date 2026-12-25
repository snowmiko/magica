/**
 * Structured event log shared by every host module.
 *
 * The plugin injects the DSH event-log service; unit tests may run without a
 * logger and simply drop diagnostic events.
 */
import type { EventLogger, LogLevel } from '@meiyukichan/dsh-magica-spellbook-contract'

let logger: Pick<EventLogger, 'logEvent'> | null = null

export function setCastboardEventLogger(next: Pick<EventLogger, 'logEvent'> | null): void {
  logger = next
}

export function eventLog(level: LogLevel, event: string, detail = ''): void {
  try {
    logger?.logEvent(level, event, detail)
  } catch {
    // Logging is diagnostic only; never let it take down the caller.
  }
}
