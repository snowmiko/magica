/**
 * Postinstall hook: copy the bundled desktop shell exe to the user's desktop, replacing an
 * older copy when possible.
 *
 * - Same-named exe already on the desktop → try to overwrite it so upgrades land automatically.
 * - Target is running/locked (EBUSY/EPERM/EACCES) → ignore; the host plugin retries on the
 *   next load, and a running shell must not break install.
 * - Bundled exe not found (e.g. source-only install) → skip with a notice; not an install failure.
 * - Copy failed for another reason → warn only.
 *
 * Contract: postinstall never exits with an error, so it cannot break `dsh plugin add` / `pnpm install`.
 * @module dsh-magica-pwa/scripts/postinstall
 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const EXE_NAME = 'DeepSeek Harness Pwa.exe'

function desktopCandidates() {
  const home = process.env.USERPROFILE || homedir()
  const oneDrive = process.env.OneDrive || process.env.OneDriveConsumer || ''
  return [
    join(home, 'Desktop'),
    ...(oneDrive ? [join(oneDrive, 'Desktop')] : []),
  ]
}

/** Windows copy failures that mean "the target exe is currently running". */
const LOCKED_CODES = new Set(['EBUSY', 'EPERM', 'EACCES'])

/**
 * Copy `source` to the desktop, overwriting an existing exe when possible. Returns a result
 * description and never throws. A locked/running target is ignored (`skipped-locked`).
 * @param {{ source: string, desktopCandidates?: string[], copy?: (source: string, target: string) => void }} options
 * @returns {{ ok: boolean, action: 'copied' | 'skipped-locked' | 'skipped-nosource' | 'failed', path?: string, message: string }}
 */
export function ensureDesktopExe({
  source,
  desktopCandidates: candidates = desktopCandidates(),
  copy = copyFileSync,
}) {
  if (!existsSync(source)) {
    return { ok: true, action: 'skipped-nosource', message: `未找到 ${source}` }
  }
  const desktop = candidates.find((dir) => existsSync(dir)) ?? candidates[0]
  const target = join(desktop, EXE_NAME)
  const targetExists = existsSync(target)
  try {
    mkdirSync(desktop, { recursive: true })
    copy(source, target)
    return { ok: true, action: 'copied', path: target, message: `已更新桌面：${target}` }
  } catch (error) {
    const code = error !== null && typeof error === 'object' && 'code' in error ? String(error.code) : ''
    if (targetExists && LOCKED_CODES.has(code)) {
      return {
        ok: true,
        action: 'skipped-locked',
        path: target,
        message: `桌面 ${EXE_NAME} 正在运行，未能覆盖（${code}），已忽略：${target}`,
      }
    }
    return { ok: false, action: 'failed', message: `复制到桌面失败（${error.message}）；插件加载时会重试` }
  }
}

function main() {
  const here = dirname(fileURLToPath(import.meta.url))
  const source = join(here, '..', 'build', EXE_NAME)
  const result = ensureDesktopExe({ source })
  if (result.action === 'failed') console.warn(`[dsh-magica-pwa] ${result.message}`)
  else console.log(`[dsh-magica-pwa] ${result.message}`)
}

// Only run when executed directly (not when imported by tests).
const invoked = process.argv[1] ? resolve(process.argv[1]) : ''
if (invoked !== '' && invoked === resolve(fileURLToPath(import.meta.url))) {
  try {
    main()
  } catch (error) {
    console.warn(`[dsh-magica-pwa] postinstall 出错（已忽略）：${error instanceof Error ? error.message : String(error)}`)
  }
}
