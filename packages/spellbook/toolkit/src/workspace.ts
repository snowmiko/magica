/**
 * Public surface of the workspace helpers.
 *
 * Registry lookup, path normalization, and lifecycle operations are split under `./workspace/`;
 * this module keeps the historical import path and export names stable.
 *
 * @module @meiyukichan/dsh-magica-toolkit/workspace
 */

export { getWorkspaceRegistry } from './workspace/registry.ts'
export { normalizeProjectPath } from './workspace/paths.ts'
export { createWorkspace, ensureWorkspace, findWorkspace } from './workspace/operations.ts'
