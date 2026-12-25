/**
 * Public entry point for the diagnostic logger implementation.
 *
 * The behavior is assembled from small collaborators: redaction rules, a bounded memory ring,
 * the weekly NDJSON journal, and the bug-report composer. This module only wires them together
 * and exposes the stable factory/utility names.
 *
 * @module @meiyukichan/dsh-magica-event-log/logger
 */

import type { EventLogger, JournalEntry } from './model.ts'
import { assertSingleSegment, resolveDefaultRoot } from './naming.ts'
import { sanitizeText } from './redact.ts'
import { renderBugReport } from './report.ts'
import { RingJournal } from './ring.ts'
import { WeeklyJournal } from './weekly-journal.ts'

export type { EventLogger, LogLevel } from './model.ts'
export { assertSingleSegment } from './naming.ts'

const MEMORY_LIMIT = 200
const DETAIL_LIMIT = 600

/** Redact one string with the diagnostic logger's rules. */
export function sanitize(text: string): string {
  return sanitizeText(text)
}

/**
 * Build a diagnostic logger for one plugin.
 * @param pluginName - Directory name under `~/.dsh/logs/`; must be one path segment, no separators.
 * @param rootDir - Optional log root override (the provider passes `dshHomePath('logs', name)`; tests use it too).
 */
export function createEventLogger(pluginName: string, rootDir?: string): EventLogger {
  assertSingleSegment(pluginName)
  const directory = rootDir ?? resolveDefaultRoot(pluginName)
  const memory = new RingJournal(MEMORY_LIMIT)
  const journal = new WeeklyJournal(directory)
  journal.start()
  let finished = false

  return {
    logEvent(level, event, detail) {
      const clean = sanitizeText(detail).slice(0, DETAIL_LIMIT)
      const entry: JournalEntry = { at: new Date().toISOString(), level, event, detail: clean }
      memory.add(entry)
      journal.record(JSON.stringify(entry))
    },

    exportLogs(header, snapshot, priorSessions) {
      return renderBugReport({
        pluginName,
        entries: memory.snapshot(),
        header,
        snapshot,
        priorSessions,
        redact: sanitizeText,
      })
    },

    readPersistentLog(maxLines = 80) {
      const limit = maxLines > 0 ? maxLines : 80
      const collected = journal.recentLines()
      return collected.length <= limit ? collected : collected.slice(collected.length - limit)
    },

    async flush() {
      await journal.flush()
    },

    dispose() {
      if (finished) return
      finished = true
      journal.dispose()
    },
  }
}
