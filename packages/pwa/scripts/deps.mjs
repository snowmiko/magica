/**
 * Toolchain resolution: this package is a workspace member; use its own devDependency links.
 * @module dsh-magica-pwa/scripts/deps
 */
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
export const PKG_ROOT = resolve(here, '..')

/** Find a relative dependency path under this package. */
export function findInPackages(relative) {
  const candidate = join(PKG_ROOT, relative)
  return existsSync(candidate) ? candidate : undefined
}

/** Resolve a required executable JS entry point. */
export function requireBin(relative, label) {
  const found = findInPackages(relative)
  if (found === undefined) {
    throw new Error(`找不到 ${label}：请先在 workspace 根目录执行 pnpm install（已查找 ${PKG_ROOT}）`)
  }
  return found
}

/** esbuild's bin entry. */
export function esbuildBin() {
  return requireBin(join('node_modules', 'esbuild', 'bin', 'esbuild'), 'esbuild')
}

/** typescript's tsc entry. */
export function tscBin() {
  return requireBin(join('node_modules', 'typescript', 'bin', 'tsc'), 'typescript')
}
