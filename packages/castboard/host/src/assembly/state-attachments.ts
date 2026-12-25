/**
 * Projection of stored attachment rows into the shape consumed by the issue-state tool.
 *
 * @module dsh-magica-castboard/host/assembly/state-attachments
 */
import { attachmentKind, type StoredAttachment } from '../pipeline/attachments.ts'
import type { IssueStateAttachment } from '../tools/index.ts'

/** One synchronized manifest row in the tool's target-model shape (kind is derived, never stored). */
export function issueStateAttachment(row: StoredAttachment): IssueStateAttachment {
  return {
    name: row.name,
    path: row.path,
    targetType: row.targetType,
    targetId: row.targetId,
    role: row.role,
    kind: attachmentKind(row),
    ...(row.state === undefined ? {} : { state: row.state }),
    ...(row.fileId === undefined ? {} : { fileId: row.fileId }),
    ...(row.size === undefined ? {} : { size: row.size }),
    ...(row.description === undefined ? {} : { description: row.description }),
  }
}

/** Shape the issue-state tool consumes: ready rows become attachments, pending rows become failures. */
export function issueStateSyncResult(
  rows: readonly StoredAttachment[],
  outputDir: string,
): { attachments: IssueStateAttachment[]; failed: { fileName?: string; reason: string }[]; outputDir: string } {
  return {
    attachments: rows.filter(row => row.state !== 'pending').map(issueStateAttachment),
    failed: rows
      .filter(row => row.state === 'pending')
      .map(row => ({ fileName: row.name, reason: 'download pending' })),
    outputDir,
  }
}
