/**
 * Small pure/IO helpers shared by the attachment index.
 *
 * @module dsh-magica-castboard/host/pipeline/attachment-support
 */
import { open, unlink } from 'node:fs/promises'

import { renameWithRetry } from '../ledger/atomic.ts'
import type {
  AttachmentAddResult,
  AttachmentRole,
  AttachmentTargetType,
  StoredAttachment,
} from './attachments.ts'

export function isTargetType(value: unknown): value is AttachmentTargetType {
  return value === 'issue' || value === 'comment'
}

export function isRole(value: unknown): value is AttachmentRole {
  return value === 'assigner' || value === 'assignee'
}

export function emptyAddResult(issueId: string, dir: string, files: readonly StoredAttachment[]): AttachmentAddResult {
  return { issueId, dir, files, added: [], skipped: [], failed: [] }
}

export async function writeAtomicFile(file: string, data: Uint8Array): Promise<void> {
  const temp = `${file}.${Math.random().toString(36).slice(2)}.tmp`
  const handle = await open(temp, 'w')
  try {
    await handle.writeFile(data)
    await handle.sync()
  } finally {
    await handle.close()
  }
  try {
    await renameWithRetry(temp, file)
  } catch (error) {
    await unlink(temp).catch(() => { /* the temporary file may already be gone */ })
    throw error
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function targetKey(targetType: AttachmentTargetType, targetId: string): string {
  return `${targetType}\u0000${targetId}`
}

export function positiveInteger(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return fallback
  return Math.floor(value)
}
