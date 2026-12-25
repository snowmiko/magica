/**
 * Plain-text bug report composition.
 */

import type { JournalEntry } from './model.ts'
import { describeTimeZone } from './time.ts'

/** Input to the report composer; the redactor is supplied by the logger so there is one rule set. */
export interface BugReportInput {
  pluginName: string
  entries: readonly JournalEntry[]
  header: Record<string, string>
  snapshot?: string[]
  priorSessions?: string[]
  redact(text: string): string
}

/** Render a report with sections for profile state, persisted history, and this session's memory ring. */
export function renderBugReport(input: BugReportInput): string {
  const { pluginName, entries, header, snapshot, priorSessions, redact } = input
  const lines: string[] = [`# ${pluginName} log export`]
  for (const [key, value] of Object.entries(header)) lines.push(`${key}: ${redact(value)}`)
  lines.push(describeTimeZone())
  lines.push('## profile state')
  lines.push(...(snapshot === undefined || snapshot.length === 0 ? ['(none)'] : snapshot.map(redact)))
  lines.push('## previous sessions (persisted log)')
  lines.push(
    ...(priorSessions === undefined || priorSessions.length === 0
      ? ['(none)']
      : priorSessions.map(redact)),
  )
  lines.push('## events this session')
  if (entries.length === 0) {
    lines.push('(none - the buffer starts empty on every start)')
  } else {
    for (const entry of entries) lines.push(`${entry.at} [${entry.level}] ${entry.event}: ${entry.detail}`)
  }
  return lines.join('\n')
}
