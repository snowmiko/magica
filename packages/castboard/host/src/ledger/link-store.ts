/**
 * Disk layer for `castboard-link.json`, the lightweight issue ⇄ task ⇄ session index.
 *
 * The file is `{ schemaVersion, revision, links: { <issueId>: IssueLink } }`. Only links
 * that are actively collaborating live here, each a few dozen bytes, and writes are
 * comment-driven and rare. The whole file is rewritten instead of appending a log, which
 * keeps a single file as the complete truth.
 *
 * All writes share one serial gate, so commit order equals call order. The lease is checked
 * again at the commit point, not just at the call site, so two hosts cannot rewrite the
 * file at once. Persistence is atomic (temp file + fsync + rename). Loading never throws: a
 * corrupt file is quarantined and the table starts empty, and bad entries are skipped.
 * Records handed to callers are frozen, and `revision` lets read-only processes detect
 * changes made by the owner.
 *
 * @module dsh-magica-castboard/host/ledger/link-store
 */
import { readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'

import { deepFreeze, persistJson } from './atomic.ts'
import { decodeLink } from './link-codec.ts'
import { isPlainObject, errorMessage as explain, gateOpen, logWarning as warn } from './ledger-support.ts'
import { WriteGate } from './write-gate.ts'
import {
  mergeLink,
  LINK_SCHEMA_VERSION,
  type IssueLinkPatch,
  type LinkIndexFile,
  type IssueLink,
} from './link-types.ts'

const LINK_FILE = 'castboard-link.json'

const ISSUE_ANCHOR = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The relationship table is keyed by issue ids only; task ids are card anchors, not peers. */
export function isIssueAnchor(id: string): boolean {
  return ISSUE_ANCHOR.test(id)
}

export interface LinkChange {
  kind: 'link-updated' | 'link-removed'
  revision: number
  issueId: string
  link?: IssueLink
}

export interface LinkStoreOptions {
  dir: string
  /**
   * Lease predicate. It is consulted at commit time, because the lease can be lost between
   * the caller's check and the write.
   */
  canWrite?: () => boolean
}

interface TableState {
  records: Map<string, IssueLink>
  generation: number
}

export class LinkStore {
  private readonly linkFilePath: string
  private readonly writePredicate: () => boolean
  private tableState: TableState = { records: new Map(), generation: 0 }
  private loaded = false
  private loading: Promise<void> | undefined
  private readonly writeGate = new WriteGate()
  private readonly changeListeners = new Set<(change: LinkChange) => void>()

  constructor(options: LinkStoreOptions) {
    this.linkFilePath = join(options.dir, LINK_FILE)
    this.writePredicate = options.canWrite ?? (() => true)
  }

  async load(): Promise<void> {
    if (this.loaded) return
    this.loading ??= this.loadTable().finally(() => { this.loading = undefined })
    await this.loading
  }

  writable(): boolean {
    return gateOpen(this.writePredicate)
  }

  /** Independent of the task and issue ledger revisions. */
  revision(): number {
    return this.tableState.generation
  }

  /** Frozen and zero-copy; do not mutate it or hold the reference long-term. */
  get(issueId: string): IssueLink | undefined {
    return this.tableState.records.get(issueId)
  }

  issueIds(): string[] {
    return Array.from(this.tableState.records.keys())
  }

  size(): number {
    return this.tableState.records.size
  }

  snapshot(): Record<string, IssueLink> {
    return Object.fromEntries(this.tableState.records)
  }

  /** Revision + snapshot in one stable read, for service consumers such as imp. */
  linkTable(): { revision: number; links: Record<string, IssueLink> } {
    return { revision: this.tableState.generation, links: this.snapshot() }
  }

  subscribe(listener: (change: LinkChange) => void): () => void {
    this.changeListeners.add(listener)
    return () => { this.changeListeners.delete(listener) }
  }

  private publish(change: LinkChange): void {
    for (const listener of [...this.changeListeners]) {
      try {
        listener(change)
      } catch {
        /* a subscriber must not break link persistence */
      }
    }
  }

  /**
   * The only write entry point: revision bump and atomic persistence happen here.
   *
   * `undefined` fields are left alone, `null` deletes them.
   */
  async patch(issueId: string, patch: IssueLinkPatch): Promise<IssueLink> {
    if (!isIssueAnchor(issueId)) throw new Error(`link patch needs an issue id: ${issueId}`)
    return this.writeGate.run(async () => {
      await this.load()
      this.ensureWritable()
      const record = deepFreeze(mergeLink(this.tableState.records.get(issueId), patch))
      const records = new Map(this.tableState.records)
      records.set(issueId, record)
      await this.replaceTable(records)
      this.publish({ kind: 'link-updated', revision: this.tableState.generation, issueId, link: record })
      return record
    })
  }

  async remove(issueId: string): Promise<boolean> {
    return this.writeGate.run(async () => {
      await this.load()
      if (!this.tableState.records.has(issueId)) return false
      this.ensureWritable()
      const removed = this.tableState.records.get(issueId)
      const records = new Map(this.tableState.records)
      records.delete(issueId)
      await this.replaceTable(records)
      this.publish({
        kind: 'link-removed',
        revision: this.tableState.generation,
        issueId,
        ...(removed === undefined ? {} : { link: removed }),
      })
      return true
    })
  }

  /**
   * Read-only processes catch up only when disk is ahead of memory.
   *
   * @returns true when a reload actually happened.
   */
  async reloadIfChanged(): Promise<boolean> {
    await this.load()
    const disk = await this.readGenerationFromDisk()
    if (disk === undefined || disk <= this.tableState.generation) return false
    await this.reloadFromDisk()
    warn('link-readonly-reloaded', `从磁盘追上关系表 revision ${String(disk)}`)
    return true
  }

  /**
   * Required before a secondary becomes owner: writing from a stale snapshot would erase
   * changes made by the process that held the lease.
   */
  async reloadFromDisk(): Promise<void> {
    this.loaded = false
    this.loading = undefined
    await this.load()
  }

  private async replaceTable(records: Map<string, IssueLink>): Promise<void> {
    const generation = this.tableState.generation + 1
    await persistJson(this.linkFilePath, {
      schemaVersion: LINK_SCHEMA_VERSION,
      revision: generation,
      links: Object.fromEntries(records),
    } satisfies LinkIndexFile)
    // Memory and revision must be replaced in one synchronous block; an await in between
    // would let a reader observe new records with a stale revision.
    this.tableState = { records, generation }
  }

  private async loadTable(): Promise<void> {
    const text = await this.readRawTable()
    if (text === undefined) {
      this.tableState = emptyTable()
    } else {
      try {
        this.tableState = this.decodeTable(text)
      } catch {
        warn('link-corrupt', `${this.linkFilePath} 不是合法 JSON，关系表从空表重建`)
        this.tableState = emptyTable()
      }
    }
    this.loaded = true
  }

  private async readRawTable(): Promise<string | undefined> {
    try {
      return await readFile(this.linkFilePath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      try {
        await rename(this.linkFilePath, `${this.linkFilePath}.corrupt-${Date.now()}`)
      } catch {
        /* Quarantine is best effort; rebuilding from empty is still the fallback */
      }
      warn('link-rebuild', `${this.linkFilePath} 不可读，关系表从空表重建`)
      return undefined
    }
  }

  /** Bad JSON is expected here and handled by the caller. */
  private decodeTable(text: string): TableState {
    const parsed = JSON.parse(text) as Partial<LinkIndexFile>
    const generation = typeof parsed.revision === 'number' && Number.isFinite(parsed.revision)
      ? parsed.revision
      : 0
    const records = new Map<string, IssueLink>()
    let rejected = 0
    const stored = isPlainObject(parsed.links) ? parsed.links : {}
    for (const issueId of Object.keys(stored)) {
      if (!isIssueAnchor(issueId)) {
        rejected += 1
        continue
      }
      const link = decodeLink(stored[issueId])
      if (link === undefined) {
        rejected += 1
        continue
      }
      records.set(issueId, deepFreeze(link))
    }
    if (rejected > 0) warn('link-partial', `丢弃 ${String(rejected)} 条不可信的关系记录`)
    return { records, generation }
  }

  private async readGenerationFromDisk(): Promise<number | undefined> {
    try {
      const parsed = JSON.parse(await readFile(this.linkFilePath, 'utf8')) as { revision?: unknown }
      return typeof parsed.revision === 'number' && Number.isFinite(parsed.revision)
        ? parsed.revision
        : undefined
    } catch {
      return undefined
    }
  }

  private ensureWritable(): void {
    if (this.writable()) return
    throw new Error('link table is read-only here: another dsh web instance holds the storage lease')
  }
}

function emptyTable(): TableState {
  return { records: new Map(), generation: 0 }
}

/**
 * Failure-tolerant `patch` for background paths.
 *
 * The link table only accelerates routing, so a write that cannot land should not abort an
 * execution round. Startup reconciliation, which must know about failures, calls `patch`
 * directly.
 */
export async function patchLinkQuiet(
  store: LinkStore,
  issueId: string,
  patch: IssueLinkPatch,
  what: string,
): Promise<IssueLink | undefined> {
  return store.patch(issueId, patch).catch((error: unknown) => {
    warn('link-write-failed', `${what} ${issueId}: ${explain(error)}`)
    return undefined
  })
}
