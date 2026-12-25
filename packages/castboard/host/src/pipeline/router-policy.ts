/**
 * Pure routing policy: candidate ordering, dependency gates, blocking comments, logging
 * defaults and fallback timers.
 *
 * @module dsh-magica-castboard/host/pipeline/router-policy
 */
import {
  MAX_DEPENDS_ON,
  URGENCIES,
  type IssueSummary,
  type Urgency,
} from '../model.ts'
import { eventLog } from '../shared/event-log.ts'

export type RouterLog = (level: 'info' | 'warn', event: string, detail?: string) => void

/**
 * Current state of one dependency.
 *
 * `found: false` = not found (missing / cleaned up / owned by someone else) -- treated as "ignore", never blocking.
 */
export interface DependencyProbe {
  issueId: string
  /** Whether it was found online. */
  found: boolean
  /** Online status (only when `found`; may be dirty data, so typed as `string`). */
  status?: string
}

export const consoleRouterLog: RouterLog = (level, event, detail) => {
  eventLog(level, event, detail ?? '')
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function blank(value: string | undefined): boolean {
  return value === undefined || value === ''
}

/** Candidate urgency weight: array order is the weight; dirty values outside the domain sort last. */
export function urgencyWeight(urgency: Urgency): number {
  const position = (URGENCIES as readonly string[]).indexOf(urgency)
  return position === -1 ? URGENCIES.length : position
}

export function statusWeight(status: IssueSummary['status']): number {
  return status === 'accepted' ? 0 : 1
}

export function tooManyDependencies(count: number): string {
  return `依赖数量 ${String(count)} 超过上限 ${String(MAX_DEPENDS_ON)}（疑似滥用），不进入规划；`
    + '确实需要这么多前置任务时，请拆成多条 issue 串成短链'
}

/**
 * Fold dependency probes into a blocking reason; `undefined` when all are satisfied (or all not found).
 *
 * Dependencies that cannot be found are ignored: not reported yet / cleaned up / another owner's 404 must not block forever.
 */
export function unmetDependency(probes: readonly DependencyProbe[]): string | undefined {
  const unresolved = probes.filter(entry => entry.found && entry.status !== 'success')
  if (unresolved.length === 0) return undefined
  const listed = unresolved.map(entry => `${entry.issueId}（${entry.status ?? '状态未知'}）`).join('、')
  const missing = probes.filter(entry => !entry.found).map(entry => entry.issueId)
  if (missing.length === 0) return `依赖尚未全部 success：${listed}`
  return `依赖尚未全部 success：${listed}；另有 ${String(missing.length)} 个依赖查不到（已忽略）：${missing.join('、')}`
}

export function blockedComment(reason: string): string {
  return `【依赖未满足，暂不进入规划】${reason}\n\n`
    + '本条 issue 保持原状态（未被标记失败/退回）。依赖全部 success 后会自动重新进入规划，无需人工干预；'
    + '若依赖已被撤销，请更新本条 issue 的 dependsOn。'
}

/** Default timer (unref'd so it does not hold the host open on exit). */
export function armDefaultRouterTimer(run: () => void | Promise<void>, delayMs: number): unknown {
  const timer = setTimeout(async () => {
    try {
      await run()
    } catch (error) {
      consoleRouterLog('warn', 'router-tick-threw', errorText(error))
    }
  }, delayMs)
  timer.unref?.()
  return timer
}

export function disarmDefaultRouterTimer(handle: unknown): void {
  clearTimeout(handle as ReturnType<typeof setTimeout>)
}
