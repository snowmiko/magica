/**
 * Adapters that bridge the optional SDK faces and workspace registry into the concrete
 * callbacks used by the runtime assembly.
 *
 * @module dsh-magica-castboard/host/assembly/runtime-adapters
 */
import type { SdkFaces } from '../pipeline/sdk-face.ts'
import type { WorkspaceFace } from '../tools/task-tools.ts'
import { toUpstreamComment } from './comment-mappers.ts'
import { errorText, note } from './runtime-support.ts'
import type { UpstreamIssueComment } from '../tools/index.ts'

export interface WorkspaceSourceOptions {
  listWorkspaces?: () => readonly { id: string; path: string; title: string }[]
  workspacePathOf?: (workspaceId: string) => string | undefined
}

/** Failed comment fetches are logged and projected as an empty list. */
export function buildUpstreamComments(faces: SdkFaces | undefined): (issueId: string) => Promise<readonly UpstreamIssueComment[]> {
  return async (issueId: string): Promise<readonly UpstreamIssueComment[]> => {
    const fetch = faces?.issueComments
    if (fetch === undefined) return []
    try {
      return (await fetch(issueId)).map(toUpstreamComment)
    } catch (error) {
      note('warn', 'issue-comments-failed', `${issueId}: ${errorText(error)}`)
      return []
    }
  }
}

/** Build the three remote write-backs from the optional SDK faces. */
export function buildRemoteIssueAdapters(faces: SdkFaces | undefined): {
  remoteRouted: ((issueId: string, input: {
    assigneeTask: string
    cwd: string
    urgency: string
    permission?: string
    assignerMeta: Record<string, unknown>
    assignedAt: number
  }) => Promise<void>) | undefined
  remoteIssue: ((issueId: string) => Promise<Record<string, unknown> | undefined>) | undefined
  remoteAbandon: ((issueId: string, assigneeMeta?: Record<string, unknown>) => Promise<void>) | undefined
} {
  const remoteRouted = faces?.routed === undefined
    ? undefined
    : async (
      issueId: string,
      input: {
        assigneeTask: string
        cwd: string
        urgency: string
        permission?: string
        assignerMeta: Record<string, unknown>
        assignedAt: number
      },
    ): Promise<void> => {
      await faces.routed!(issueId, {
        assigneeTask: input.assigneeTask,
        cwd: input.cwd,
        urgency: input.urgency,
        ...(input.permission === undefined ? {} : { permission: input.permission }),
        assignerMeta: input.assignerMeta,
        assignedAt: new Date(input.assignedAt).toISOString(),
      })
    }
  const remoteIssue = faces?.issueGet === undefined
    ? undefined
    : (issueId: string) => faces.issueGet!(issueId)
  const remoteAbandon = faces?.abandon === undefined
    ? undefined
    : async (issueId: string, assigneeMeta?: Record<string, unknown>): Promise<void> => {
      await faces.abandon!([issueId], assigneeMeta)
    }
  return { remoteRouted, remoteIssue, remoteAbandon }
}

/** Registry-backed workspace face used when the caller did not inject a custom one. */
export function buildFallbackWorkspaces(options: WorkspaceSourceOptions): WorkspaceFace {
  const list = (): readonly { id: string; path: string; title: string }[] => options.listWorkspaces?.() ?? []
  const normalize = (value: string): string => value.replace(/[\\/]+$/, '').toLowerCase()
  return {
    resolveByPath: async path => {
      const target = normalize(path)
      const hit = list().find(candidate => normalize(candidate.path) === target)
      return hit === undefined ? undefined : { id: hit.id }
    },
    get: id => {
      const hit = list().find(candidate => candidate.id === id)
      if (hit !== undefined) return { id: hit.id, path: hit.path, title: hit.title }
      const path = options.workspacePathOf?.(id)
      return path === undefined ? undefined : { id, path, title: id }
    },
    list: () => list().map(item => ({ ...item })),
  }
}

/** Resolve a cwd to a workspace, registering it once when the wiring layer allows. */
export function buildWorkspaceResolver(
  workspaces: WorkspaceFace,
  register: ((cwd: string) => Promise<string | undefined>) | undefined,
  onError: (detail: string) => void,
): (cwd: string) => Promise<{ id: string; path: string } | undefined> {
  return async (cwd: string): Promise<{ id: string; path: string } | undefined> => {
    const found = await workspaces.resolveByPath(cwd)
    if (found !== undefined) {
      const full = workspaces.get(found.id)
      if (full !== undefined) return { id: full.id, path: full.path }
    }
    // The directory exists but is not a dsh workspace yet, so the assembly layer registers it once.
    if (register === undefined) return undefined
    try {
      const id = await register(cwd)
      return id === undefined ? undefined : { id, path: cwd }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      onError(`${cwd}: ${detail}`)
      return undefined
    }
  }
}
