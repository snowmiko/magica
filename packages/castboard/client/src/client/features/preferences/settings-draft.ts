/**
 * Draft helpers shared by the settings tabs: row shapes, unique keys and title checks.
 *
 * @module dsh-magica-castboard/client/features/preferences/settings-draft
 */
export type SettingsTab = 'exec' | 'plan' | 'workspaces' | 'strategy' | 'accept'

export interface WorkspaceNoteDraft {
  key: number
  workspaceId: string
  description: string
}

export interface RouterStrategyDraft {
  key: number
  id: string
  name: string
  text: string
}

export interface AcceptanceDraftRow {
  key: number
  id: string
  title: string
  type: 'issue' | 'close'
  description: string
}

let rowCounter = 1

export function nextRowKey(): number {
  return rowCounter++
}

export function draftId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
}

export function normalizeTitle(value: string): string {
  return value.normalize('NFKC').toLowerCase()
}

export function duplicateTitles(rows: readonly { title: string }[]): Set<string> {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const key = normalizeTitle(row.title.trim())
    if (key === '') continue
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const result = new Set<string>()
  for (const [key, count] of counts) if (count > 1) result.add(key)
  return result
}

export function sameRecord(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every(key => a[key] === b[key])
}
