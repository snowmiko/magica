/**
 * Session-ledger record schema: persisted fields, version rules, filename validation, and parsing.
 *
 * The JSON shape produced here is a contract file and must stay stable.
 */

/** Current ledger version (records newer than this are rejected). */
export const STORE_VERSION = 2

/** Ledger subdirectory name. */
export const STORE_SUBDIR = 'sessions'

/** Allowed session-id characters, used for read / write / delete filenames. */
export const SAFE_ID = /^[A-Za-z0-9._-]{1,200}$/

/** Session kind (used to detect cross-facade misuse). */
export type SessionKind = 'ephemeral' | 'workspace'

/** Model route stored in a ledger record. */
export interface SessionRecordModel {
  provider: string
  model: string
  /** Written for ephemeral sessions only. */
  reasoningEffort?: string
}

/** One ledger record. */
export interface SessionRecord {
  version: number
  sessionId: string
  kind: SessionKind
  createdAt: number
  updatedAt: number
  model?: SessionRecordModel
  /** Preset name or sandbox mode name. */
  permission?: string
  /** Ephemeral sessions only. */
  cwd?: string
  /** Workspace sessions only. */
  workspaceId?: string
  /** Workspace sessions only. */
  workspacePath?: string
  agentPresetId?: string
  /** Workspace sessions only. */
  title?: string
  /** A custom `setup` was used at creation (resume must supply it again). */
  customSetup?: boolean
  /** Canonical id of the creating agent. v1 records omit it and are treated as dsh. */
  agent?: string
  /** Originally requested alias, recorded only when a fallback happened. */
  requestedAgent?: string
  /** `requestedAgent` was absent and the session actually ran under `agent`. */
  agentFallback?: boolean
}

/** A single unreadable record encountered while loading (diagnostic data). */
export interface SessionRecordLoadError {
  path: string
  message: string
}

const PERSISTED_STRING_FIELDS = [
  'permission',
  'cwd',
  'workspaceId',
  'workspacePath',
  'agentPresetId',
  'title',
  'agent',
  'requestedAgent',
] as const

/** Parse the `model` member of a persisted record, rejecting malformed shapes. */
export function parseModelRef(value: unknown): SessionRecordModel | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const candidate = value as { provider?: unknown; model?: unknown; reasoningEffort?: unknown }
  if (typeof candidate.provider !== 'string' || typeof candidate.model !== 'string') return undefined
  const model: SessionRecordModel = { provider: candidate.provider, model: candidate.model }
  if (typeof candidate.reasoningEffort === 'string' && candidate.reasoningEffort !== '') {
    model.reasoningEffort = candidate.reasoningEffort
  }
  return model
}

/** Convert an already-parsed JSON value into a ledger record, or `null` when it is not one. */
export function parseRecord(value: unknown): SessionRecord | null {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  const sessionId = raw['sessionId']
  const kind = raw['kind']
  if (typeof sessionId !== 'string' || sessionId === '') return null
  if (kind !== 'ephemeral' && kind !== 'workspace') return null
  const versionRaw = raw['version']
  const record: SessionRecord = {
    version: typeof versionRaw === 'number' ? versionRaw : STORE_VERSION,
    sessionId,
    kind,
    createdAt: typeof raw['createdAt'] === 'number' && Number.isFinite(raw['createdAt']) ? raw['createdAt'] : 0,
    updatedAt: 0,
  }
  const updatedAt = raw['updatedAt']
  record.updatedAt = typeof updatedAt === 'number' && Number.isFinite(updatedAt) ? updatedAt : record.createdAt
  const model = parseModelRef(raw['model'])
  if (model !== undefined) record.model = model
  for (const field of PERSISTED_STRING_FIELDS) {
    const candidate = raw[field]
    if (typeof candidate === 'string' && candidate !== '') record[field] = candidate
  }
  if (raw['customSetup'] === true) record.customSetup = true
  if (raw['agentFallback'] === true) record.agentFallback = true
  return record
}

/** Session id → filename; throws when the id contains characters outside the safe set. */
export function recordFileName(sessionId: string): string {
  if (!SAFE_ID.test(sessionId)) {
    throw new Error(
      `session id "${sessionId}" is not usable as a store file name `
        + '(allowed: A-Z a-z 0-9 . _ -, length 1-200)',
    )
  }
  return `${sessionId}.json`
}

/** Build the exact JSON snapshot written for a record (allowlist only, stable field order). */
export function serializeRecord(record: SessionRecord): string {
  return `${JSON.stringify(record, null, 2)}\n`
}
