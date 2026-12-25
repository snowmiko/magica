/**
 * Small helpers shared by the ledger stores: logging, error text, and plain-object
 * narrowing. Kept outside any one store so the stores can share the same edge behavior.
 *
 * @module dsh-magica-castboard/host/ledger/ledger-support
 */
import { eventLog } from '../shared/event-log.ts'

/** Warn-level ledger event; detail is stringified so arbitrary values are safe. */
export function logWarning(event: string, detail: unknown): void {
  eventLog('warn', event, String(detail))
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A throwing lease predicate counts as "not writable" rather than escaping. */
export function gateOpen(check: () => boolean): boolean {
  let open = false
  try {
    open = check()
  } catch {
    /* A throwing predicate = not writable */
  }
  return open
}
