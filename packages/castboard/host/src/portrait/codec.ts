/**
 * Portrait ledger file decoding: tolerate malformed rows and keep usable entries.
 *
 * @module dsh-magica-castboard/host/portrait/codec
 */
import type { PortraitLedgerData, PortraitPhase, PortraitSessionState, PortraitWorkspaceRecord } from './store.ts'

// A malformed record is dropped; the rest of the file still loads.
export function parseLedger(text: string): PortraitLedgerData {
  const raw = JSON.parse(text) as unknown
  if (raw === null || typeof raw !== 'object') return { batch: '', workspaces: [] }
  const source = raw as { batch?: unknown; session?: unknown; workspaces?: unknown }
  const batch = typeof source.batch === 'string' ? source.batch : ''
  const session = source.session !== null && typeof source.session === 'object'
    ? source.session as PortraitSessionState
    : undefined
  const workspaces: PortraitWorkspaceRecord[] = []
  if (Array.isArray(source.workspaces)) {
    for (const item of source.workspaces) {
      const entry = toEntry(item)
      if (entry !== undefined) workspaces.push(entry)
    }
  }
  return { batch, ...(session === undefined ? {} : { session }), workspaces }
}

export function toEntry(value: unknown): PortraitWorkspaceRecord | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  if (typeof raw.id !== 'string' || raw.id === '') return undefined
  const status: PortraitPhase = raw.status === 'done' || raw.status === 'in_progress' ? raw.status : 'pending'
  return {
    id: raw.id,
    path: typeof raw.path === 'string' ? raw.path : '',
    title: typeof raw.title === 'string' ? raw.title : '',
    status,
    ...(raw.disabled === true ? { disabled: true } : {}),
    ...(typeof raw.attempts === 'number' && Number.isFinite(raw.attempts) ? { attempts: raw.attempts } : {}),
    ...(typeof raw.error === 'string' && raw.error !== '' ? { error: raw.error } : {}),
    ...(typeof raw.startedAt === 'number' ? { startedAt: raw.startedAt } : {}),
    ...(typeof raw.doneAt === 'number' ? { doneAt: raw.doneAt } : {}),
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
