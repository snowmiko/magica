/**
 * Directory-backed session ledger.
 *
 * Ordering invariants:
 * - `put`: the atomic on-disk write succeeds first, then the in-memory cache is updated;
 * - `remove`: the file is deleted first, then the cache entry (the opposite order could make a
 *   record appear gone while still present on disk, causing a resume to start a new session).
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  parseRecord,
  recordFileName,
  serializeRecord,
  STORE_VERSION,
  type SessionRecord,
  type SessionRecordLoadError,
} from './schema.ts'

/** Ledger backed by one directory (one instance per directory in the process). */
export class SessionRecordStore {
  readonly sessionsDir: string
  private readonly fallbackDirs: readonly string[]
  private readonly cache = new Map<string, SessionRecord>()
  private readonly failures: SessionRecordLoadError[] = []
  private readonly reportedPaths = new Set<string>()
  private scanned = false
  private directoryReady = false

  constructor(dir: string, legacyDirs: readonly string[] = []) {
    this.sessionsDir = dir
    this.fallbackDirs = legacyDirs.filter(candidate => candidate !== dir)
  }

  /** Unreadable records found during a scan (reading this property triggers a full scan). */
  get loadErrors(): readonly SessionRecordLoadError[] {
    this.scanDirectory()
    return this.failures
  }

  /** Direct single-file read without scanning the directory (the resume hot path). */
  get(sessionId: string): SessionRecord | null {
    const cached = this.cache.get(sessionId)
    if (cached !== undefined) return cached
    let name: string
    try {
      name = recordFileName(sessionId)
    } catch {
      return null
    }
    const path = join(this.sessionsDir, name)
    let text: string
    try {
      text = readFileSync(path, 'utf8')
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOENT') return this.readFromFallbackDirs(name)
      // Only ENOENT means "absent from the ledger".
      this.rememberFailure(path, `read failed (${code ?? 'unknown'}): ${String(error)}`)
      return null
    }
    const record = this.parseRecordFile(path, text)
    if (record !== null) this.cache.set(record.sessionId, record)
    return record
  }

  /** All records, newest `createdAt` first. */
  list(): SessionRecord[] {
    this.scanDirectory()
    return [...this.cache.values()].sort((a, b) => b.createdAt - a.createdAt)
  }

  /** Atomic write: temp file, rename, then cache update. */
  put(input: Omit<SessionRecord, 'version' | 'updatedAt'> & { updatedAt?: number }): SessionRecord {
    this.prepareDirectory()
    const normalized: SessionRecord = {
      // Explicit allowlist projection: the ledger is a contract file, so fields the caller happens to
      // pass must not be serialized (previously unknown fields leaked into the JSON).
      sessionId: input.sessionId,
      kind: input.kind,
      createdAt: input.createdAt,
      updatedAt: input.updatedAt ?? Date.now(),
      version: STORE_VERSION,
      ...(input.cwd !== undefined ? { cwd: input.cwd } : {}),
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.permission !== undefined ? { permission: input.permission } : {}),
      ...(input.model !== undefined ? { model: input.model } : {}),
      ...(input.workspaceId !== undefined ? { workspaceId: input.workspaceId } : {}),
      ...(input.workspacePath !== undefined ? { workspacePath: input.workspacePath } : {}),
      ...(input.agentPresetId !== undefined ? { agentPresetId: input.agentPresetId } : {}),
      ...(input.customSetup !== undefined ? { customSetup: input.customSetup } : {}),
      ...(input.agent !== undefined ? { agent: input.agent } : {}),
      ...(input.requestedAgent !== undefined ? { requestedAgent: input.requestedAgent } : {}),
      ...(input.agentFallback !== undefined ? { agentFallback: input.agentFallback } : {}),
    }
    const target = join(this.sessionsDir, recordFileName(normalized.sessionId))
    const tempFile = `${target}.tmp-${process.pid.toString(36)}-${Date.now().toString(36)}`
    writeFileSync(tempFile, serializeRecord(normalized), 'utf8')
    renameSync(tempFile, target)
    this.cache.set(normalized.sessionId, normalized)
    return normalized
  }

  /** Delete from disk first, then from the cache. */
  remove(sessionId: string): boolean {
    let name: string
    try {
      name = recordFileName(sessionId)
    } catch {
      return false
    }
    const path = join(this.sessionsDir, name)
    if (!existsSync(path)) {
      this.cache.delete(sessionId)
      return false
    }
    try {
      rmSync(path, { force: true })
    } catch {
      return false
    }
    this.cache.delete(sessionId)
    return true
  }

  private readFromFallbackDirs(name: string): SessionRecord | null {
    for (const legacyDir of this.fallbackDirs) {
      const legacyPath = join(legacyDir, name)
      try {
        const legacyText = readFileSync(legacyPath, 'utf8')
        const legacyRecord = this.parseRecordFile(legacyPath, legacyText)
        if (legacyRecord === null) return null
        this.cache.set(legacyRecord.sessionId, legacyRecord)
        // Best-effort canonical copy; a read-only home must not prevent resume.
        try { this.put(legacyRecord) } catch { /* keep serving the legacy record */ }
        return legacyRecord
      } catch {
        // Try the next fallback directory.
      }
    }
    return null
  }

  private rememberFailure(path: string, message: string): void {
    if (this.reportedPaths.has(path)) return
    this.reportedPaths.add(path)
    this.failures.push({ path, message })
  }

  private prepareDirectory(): void {
    if (this.directoryReady) return
    mkdirSync(this.sessionsDir, { recursive: true })
    this.directoryReady = true
  }

  private parseRecordFile(path: string, text: string): SessionRecord | null {
    let parsed: unknown
    try {
      parsed = JSON.parse(text) as unknown
    } catch (error) {
      this.rememberFailure(path, error instanceof Error ? error.message : String(error))
      return null
    }
    const record = parseRecord(parsed)
    if (record === null) {
      this.rememberFailure(path, 'not a session record (missing sessionId / kind)')
      return null
    }
    if (record.version > STORE_VERSION) {
      this.rememberFailure(
        path,
        `record version ${record.version} is newer than this build supports (${STORE_VERSION})`,
      )
      return null
    }
    return record
  }

  private scanDirectory(): void {
    if (this.scanned) return
    this.scanned = true
    let names: string[]
    try {
      names = readdirSync(this.sessionsDir)
    } catch {
      return
    }
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      const path = join(this.sessionsDir, name)
      try {
        const record = this.parseRecordFile(path, readFileSync(path, 'utf8'))
        if (record !== null) this.cache.set(record.sessionId, record)
      } catch {
        // The file may vanish between readdir and read; skip such entries.
      }
    }
    // Migrate records from the old `storages/magica` directory lazily. The old
    // directory is left as-is; `storages/spellbook` becomes the canonical copy.
    for (const legacyDir of this.fallbackDirs) {
      const legacyNames = this.readJsonNames(legacyDir)
      for (const name of legacyNames) {
        const path = join(legacyDir, name)
        try {
          const record = this.parseRecordFile(path, readFileSync(path, 'utf8'))
          if (record === null || this.cache.has(record.sessionId)) continue
          this.cache.set(record.sessionId, record)
          this.put(record)
        } catch {
          // A legacy file removed concurrently is not an error.
        }
      }
    }
  }

  private readJsonNames(dir: string): string[] {
    try {
      return readdirSync(dir).filter(name => name.endsWith('.json'))
    } catch {
      return []
    }
  }
}
