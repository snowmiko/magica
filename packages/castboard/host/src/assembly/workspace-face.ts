/**
 * Deferred workspace-registry face: resolves the registry on every call so an appearance
 * after construction is picked up without rebuilding dependent services.
 *
 * @module dsh-magica-castboard/host/assembly/workspace-face
 */
import { workspaceFace, type WorkspaceFace } from '../tools/task-tools.ts'

export interface WorkspaceEntity {
  id: unknown
  path: string
  title: string
}

export interface WorkspaceRegistryLike {
  get?: (id: string) => WorkspaceEntity | undefined
  list?: () => readonly WorkspaceEntity[]
  resolveByPath?: (path: string) => Promise<WorkspaceEntity | undefined>
  archiveSession?: (sessionId: string) => Promise<void>
}

export const EMPTY_WORKSPACES: WorkspaceFace = {
  resolveByPath: async () => undefined,
  get: () => undefined,
  list: () => [],
}

export function lazyWorkspaceFace(registry: () => WorkspaceRegistryLike | undefined): WorkspaceFace {
  const current = (): WorkspaceFace => {
    const found = registry()
    return found === undefined ? EMPTY_WORKSPACES : workspaceFace(found as never)
  }
  return {
    resolveByPath: path => current().resolveByPath(path),
    get: id => current().get(id),
    list: () => current().list(),
  }
}
