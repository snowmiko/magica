/**
 * Workspace lookup, ensure, and create operations over the optional registry.
 *
 * Degradation rules: with no registry present, lookup and ensure return `undefined`, while an
 * explicit create throws because there is no workspace object to return.
 */

import type { Context } from '@deepseek-ai/cordis'
import type {
  DshWorkspaceLike,
  ToolkitEnsureWorkspaceOptions,
} from '@meiyukichan/dsh-magica-spellbook-contract'
import { normalizeProjectPath } from './paths.ts'
import { getWorkspaceRegistry } from './registry.ts'

export async function findWorkspace(
  ctx: Context,
  projectPath: string,
): Promise<DshWorkspaceLike | undefined> {
  if (projectPath === '') throw new Error('findWorkspace requires a non-empty project path')
  const registry = getWorkspaceRegistry(ctx)
  if (registry === undefined) return undefined
  return registry.resolveByPath(normalizeProjectPath(projectPath))
}

export async function ensureWorkspace(
  ctx: Context,
  projectPath: string,
  options: ToolkitEnsureWorkspaceOptions = {},
): Promise<DshWorkspaceLike | undefined> {
  if (projectPath === '') throw new Error('ensureWorkspace requires a non-empty project path')
  const registry = getWorkspaceRegistry(ctx)
  if (registry === undefined) return undefined
  const canonical = normalizeProjectPath(projectPath)
  const known = await registry.resolveByPath(canonical)
  const workspace = known ?? (await registry.create(canonical, options.title))
  if (options.attachSessionId !== undefined && typeof workspace.attachSession === 'function') {
    await workspace.attachSession(options.attachSessionId as Parameters<DshWorkspaceLike['attachSession']>[0])
  }
  return workspace
}

export async function createWorkspace(
  ctx: Context,
  projectPath: string,
  title?: string,
): Promise<DshWorkspaceLike> {
  if (projectPath === '') throw new Error('createWorkspace requires a non-empty project path')
  const registry = getWorkspaceRegistry(ctx)
  if (registry === undefined) {
    throw new Error(
      'createWorkspace cannot run without the optional workspaceRegistry service '
        + '(headless or test host without dsh-workspace)',
    )
  }
  return registry.create(normalizeProjectPath(projectPath), title)
}
