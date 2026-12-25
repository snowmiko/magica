/**
 * Worklab path layout, portrait target filtering and workspace path helpers.
 *
 * @module dsh-magica-castboard/host/pipeline/worklab-paths
 */
import { join, parse, resolve } from 'node:path'

export const WORKLAB_DIR = 'storages/castboard/worklabs'

export const WORKLAB_PORTRAITS_DIR = `${WORKLAB_DIR}/workspaces`

export const WORKLAB_INDEX_FILE = `${WORKLAB_PORTRAITS_DIR}/index.md`

export const WORKLAB_RECORD_FILE = `${WORKLAB_DIR}/workspaces.json`

export const WORKLAB_WORKSPACES_CUSTOM_FILE = `${WORKLAB_DIR}/workspaces-custom.json`

export const WORKLAB_STRATEGY_CUSTOM_FILE = `${WORKLAB_DIR}/strategy-custom.json`

const ATTACHMENTS_DIR = 'storages/castboard/attachments'

function foldPath(path: string): string {
  return path.toLowerCase().replace(/[\\/]+$/, '')
}

/** Compare two **already folded** paths: `candidate` is `root` itself or lies under it. */
function withinFolded(root: string, candidate: string): boolean {
  return candidate === root
    || candidate.startsWith(`${root}\\`)
    || candidate.startsWith(`${root}/`)
}

function resolveCandidate(rawPath: string): string | undefined {
  const trimmed = rawPath.trim()
  if (trimmed === '') return undefined
  try {
    return resolve(trimmed)
  } catch {
    return undefined
  }
}

function hitsExactEntry(target: string, entries: readonly string[] | undefined): boolean {
  if (entries === undefined) return false
  const foldedTarget = foldPath(target)
  return entries.some(entry => {
    const value = entry.trim()
    return value !== '' && foldPath(resolve(value)) === foldedTarget
  })
}

/** Lies inside an entry's **subtree** (including the entry itself; case and trailing slashes ignored). */
function hitsSubtreeEntry(target: string, entries: readonly string[] | undefined): boolean {
  if (entries === undefined) return false
  const foldedTarget = foldPath(target)
  return entries.some(entry => {
    const value = entry.trim()
    return value !== '' && withinFolded(foldPath(resolve(value)), foldedTarget)
  })
}

/**
 * Exclusions for {@link isPortraitTarget}. The two semantics must not be merged:
 *
 * - `excludeSelf`: exclude only these paths **themselves**; subdirectories are still scanned (used for the home directory);
 * - `excludeSubtrees`: skip the path **and its whole subtree** (used for the workbench / artifact directories).
 */
export interface PortraitPathFilter {
  readonly excludeSelf?: readonly string[]
  readonly excludeSubtrees?: readonly string[]
}

interface TargetSnapshot {
  readonly target: string
  readonly root: string
  readonly filter: PortraitPathFilter
}

/** One rejection rule: true means this path gets no portrait. */
type TargetRejection = (snapshot: TargetSnapshot) => boolean

/**
 * Rejection rules, run in order; any hit excludes the path:
 *
 * 1. the whole Windows C: drive (Linux `root` is always `/`, so this never hits);
 * 2. a top-level drive itself (`D:\`, `/`);
 * 3. paths matched exactly by `excludeSelf`;
 * 4. subtrees covered by `excludeSubtrees`.
 *
 * On Linux, do **not** add a system-directory blacklist: the only hard constraint there is "top-level drive", and whatever entered the registry is a project.
 */
const TARGET_REJECTIONS: readonly TargetRejection[] = [
  snapshot => /^c:/i.test(snapshot.root),
  snapshot => foldPath(snapshot.target) === foldPath(snapshot.root),
  snapshot => hitsExactEntry(snapshot.target, snapshot.filter.excludeSelf),
  snapshot => hitsSubtreeEntry(snapshot.target, snapshot.filter.excludeSubtrees),
]

/**
 * Whether this path should get a portrait.
 *
 * The home directory excludes only itself, not its subtree: a service account's home is `/root` and all projects
 * live under it, so excluding the subtree would eat every project (this happened in production).
 *
 * @param rawPath - Path to judge (may be relative).
 * @param filter - Exclusions.
 * @returns true when a portrait should be written.
 */
export function isPortraitTarget(rawPath: string, filter: PortraitPathFilter): boolean {
  const target = resolveCandidate(rawPath)
  if (target === undefined) return false
  const root = parse(target).root
  if (root === '') return false
  const snapshot: TargetSnapshot = { target, root, filter }
  return !TARGET_REJECTIONS.some(rejects => rejects(snapshot))
}

/**
 * Drop **container directories**: when one registered workspace is the parent of another registered workspace,
 *
 * it is not a project. Judge only by the **registered set**, never guess the disk layout: when the registry contains
 * both `D:\projects-code\llm` and a repository under it, a portrait for the parent is wasted work, and the router could dispatch to the "container root".
 *
 * @param items - Filtered workspace list.
 * @returns The list without container directories (order preserved).
 */
export function dropContainerWorkspaces<T extends { path: string }>(items: readonly T[]): T[] {
  const folded = items.map(item => foldPath(item.path))
  return items.filter((_, index) => {
    const own = folded[index] ?? ''
    if (own === '') return true
    return !folded.some((candidate, candidateIndex) => (
      candidateIndex !== index
      && candidate !== ''
      && candidate !== own
      && withinFolded(own, candidate)
    ))
  })
}

export function portraitFileFor(home: string, workspaceId: string): string {
  return join(home, WORKLAB_PORTRAITS_DIR, `${workspaceId}.md`)
}

export function attachmentTargetDir(home: string, issueId: string): string {
  return join(home, ATTACHMENTS_DIR, issueId, 'input')
}
