/**
 * Artifact upload/attach adapter for the shared-library client.
 *
 * @module dsh-magica-castboard/host/assembly/artifact-io
 */
import { readFile } from 'node:fs/promises'

import type { CastboardClientLike } from '../pipeline/sdk-face.ts'
import type { ArtifactAttachmentSpec } from '../pipeline/uplink.ts'

/** SDK calls may return `{ ok, data }` or a direct value. */
export function unwrapSdk<T>(value: unknown): T | undefined {
  if (value === null || typeof value !== 'object') return value as T | undefined
  if ('ok' in value) {
    const envelope = value as { ok: boolean; data?: T }
    return envelope.ok ? envelope.data : undefined
  }
  return value as T
}

/** Upload an artifact and return its remote file id; attaching to the issue is separate. */
export async function uploadArtifact(client: CastboardClientLike | undefined, path: string, fileName: string): Promise<string> {
  const upload = client?.file?.upload as ((input: { name: string; data: Uint8Array }) => Promise<unknown>) | undefined
  if (upload === undefined) throw new Error('产物上传通道不可用（缺少 file.upload）')
  const data = await readFile(path)
  const payload = unwrapSdk<{ fileId?: unknown }>(await upload({ name: fileName, data }))
  const fileId = payload?.fileId
  if (typeof fileId !== 'string' || fileId === '') throw new Error('file.upload 未返回 fileId')
  return fileId
}

export interface AttachmentTarget {
  readonly targetType: 'issue' | 'comment'
  readonly targetId: string
}

export async function attachArtifact(
  client: CastboardClientLike | undefined,
  target: AttachmentTarget,
  spec: ArtifactAttachmentSpec,
): Promise<void> {
  const add = (client?.issue?.attachment?.add
    ?? client?.issue?.attachments?.add
    ?? client?.issueAttachmentAdd) as
    | ((items: readonly Record<string, unknown>[]) => Promise<unknown>)
    | undefined
  if (add === undefined) throw new Error('产物挂载通道不可用（缺少 attachments.add）')
  await add([{
    targetType: target.targetType,
    targetId: target.targetId,
    fileId: spec.fileId,
    fileName: spec.fileName,
    role: spec.role,
    ...(spec.description === undefined ? {} : { description: spec.description }),
  }])
}
