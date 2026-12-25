/**
 * Build:
 * 1. esbuild compiles the host `lib/index.js` (no sourcemap);
 * 2. run `cargo build --release` in `rust/`;
 * 3. copy the exe to `build/DeepSeek Harness Pwa.exe` and the desktop;
 * 4. clear `lib/` and `build/` before building.
 *
 * Desktop settings live in the shell, so this package is host-only: `lib/` contains `index.js` and `lib/types/**`.
 * @module dsh-magica-pwa/scripts/build
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { PKG_ROOT, esbuildBin, tscBin } from './deps.mjs'

const EXE_NAME = 'DeepSeek Harness Pwa.exe'
const LIB = join(PKG_ROOT, 'lib')
const BUILD = join(PKG_ROOT, 'build')
const RUST = join(PKG_ROOT, 'rust')
/** Release/CI builds can opt out of overwriting the desktop exe (e.g. while the app is running). */
const SKIP_DESKTOP_COPY = process.env.DSH_PWA_SKIP_DESKTOP_COPY === '1'

function run(label, command, args, cwd = PKG_ROOT) {
  const result = spawnSync(command, args, { stdio: 'inherit', cwd })
  if (result.error !== undefined) {
    throw new Error(`[build] ${label} 启动失败：${result.error.message}`)
  }
  if (result.status !== 0) {
    throw new Error(`[build] ${label} 退出码 ${String(result.status)}`)
  }
}

function clean() {
  for (const target of [LIB, BUILD]) {
    if (existsSync(target)) rmSync(target, { recursive: true, force: true })
  }
  mkdirSync(LIB, { recursive: true })
  mkdirSync(BUILD, { recursive: true })
}

function buildHost(esbuild) {
  run('host bundle', process.execPath, [
    esbuild,
    join(PKG_ROOT, 'src', 'index.ts'),
    '--bundle',
    '--format=esm',
    '--platform=node',
    '--target=node22',
    '--minify',
    '--legal-comments=none',
    `--outfile=${join(LIB, 'index.js')}`,
    '--external:@deepseek-ai/*',
    '--log-level=warning',
  ])
}

function declarations() {
  const tsc = tscBin()
  run('dts', process.execPath, [tsc, '-p', join(PKG_ROOT, 'tsconfig.dts.json')])
  if (!existsSync(join(LIB, 'types', 'index.d.ts'))) {
    throw new Error('[build] 没生成 lib/types/index.d.ts')
  }
}

function cargoBuild() {
  run('cargo build --release', 'cargo', ['build', '--release'], RUST)
}

function copyExecutables() {
  const release = join(RUST, 'target', 'release', 'dsh-magica-pwa.exe')
  if (!existsSync(release)) throw new Error(`[build] 找不到 Rust 产物：${release}`)

  const localExe = join(BUILD, EXE_NAME)
  copyFileSync(release, localExe)
  if (SKIP_DESKTOP_COPY) {
    console.log(`[build] ${EXE_NAME}: ${localExe}`)
    console.log('[build] 已跳过桌面复制（DSH_PWA_SKIP_DESKTOP_COPY=1）')
    return
  }

  const desktopDir = join(process.env.USERPROFILE ?? homedir(), 'Desktop')
  const desktopExe = join(desktopDir, EXE_NAME)
  try {
    mkdirSync(desktopDir, { recursive: true })
    copyFileSync(localExe, desktopExe)
  } catch (error) {
    const code = error !== null && typeof error === 'object' && 'code' in error ? String(error.code) : ''
    const busy = code === 'EBUSY' || code === 'EPERM' || code === 'EACCES'
    const hint = busy
      ? `桌面上的 ${EXE_NAME} 可能正在运行或被占用，请先关闭正在运行的 DeepSeek Harness Pwa 后重试。`
      : '请检查桌面目录是否存在且可写。'
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`[build] 无法复制桌面壳到 ${desktopExe}\n[build] ${hint}\n[build] ${code === '' ? detail : `${code}: ${detail}`}`)
  }

  console.log(`[build] ${EXE_NAME}: ${localExe}`)
  console.log(`[build] 桌面已更新: ${desktopExe}`)
}

function assertShape() {
  const entries = readdirSync(LIB).sort()
  const allowed = new Set(['index.js', 'types'])
  const unexpected = entries.filter(name => !allowed.has(name))
  if (unexpected.length > 0) throw new Error(`[build] lib/ 里出现多余产物：${unexpected.join(', ')}`)
  if (!existsSync(join(LIB, 'index.js'))) throw new Error('[build] 缺少 index.js')
}

function build() {
  clean()
  const esbuild = esbuildBin()
  buildHost(esbuild)
  declarations()
  cargoBuild()
  copyExecutables()
  assertShape()
  const size = name => `${(statSync(join(LIB, name)).size / 1024).toFixed(1)} KiB`
  console.log(`[build] lib/index.js  ${size('index.js')}`)
  console.log('[build] done')
}

try {
  build()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
