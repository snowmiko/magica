/**
 * Pure settlement rules: map a turn outcome to an execution-record outcome and the
 * board destination, plus the finite failure policy.
 *
 * @module dsh-magica-castboard/host/exec/settlement-plan
 */
import type { SettlePlan, TaskRecord, TurnSettlementLike } from '../model.ts'

export interface SystemCommentDraft {
  body: string
  /** i18n key for rendering this message in the UI language. */
  systemKey: string
  systemParams?: Record<string, string>
  createdAt: number
}

/**
 * Persistence point for system comments. It sits outside mutate because it writes files
 * asynchronously. `hasFrom` tells apart "handed off but did not move the column" from
 * "did not hand off at all"; treat a failed read as `false` (warn more strongly).
 */
export interface SystemCommentSink {
  addSystem(anchorId: string, draft: SystemCommentDraft): Promise<unknown> | unknown
  hasFrom?(anchorId: string, sessionId: string): Promise<boolean>
}

const FAILURE_REASONS: Readonly<Record<string, string>> = {
  blocked: '执行被阻塞（等待审批或人工交互未完成）',
  'max-tokens': '输出被截断（max-tokens）',
  interrupted: '执行被中断（崩溃恢复关闭的孤儿 turn）',
  forked: '会话已分叉（forked），本轮不再继续',
  error: '执行失败（turn/end: error）',
}

/**
 * A card that keeps failing this many times in a row is terminated automatically (no longer returned to todo).
 *
 * Without a limit the scheduler loops forever: "start session → fail → back to todo → start again",
 * which shows up in the UI as a screen full of auto-created sessions (observed).
 */
export const MAX_FAILED_ATTEMPTS = 3

/**
 * "Did not finish" never counts as success: only `completed` succeeds; `aborted` is a
 * user cancellation; everything else, including no observed outcome, goes back to todo
 * as a failure with a reason.
 */
export function settlePlan(settlement: TurnSettlementLike): SettlePlan {
  switch (settlement.kind) {
    case 'completed':
      return { outcome: 'succeeded' }
    case 'aborted':
      // User cancellation (or a watchdog abort) is not a failure, but it is definitely
      // not success either.
      return { outcome: 'cancelled', to: 'todo' }
    case undefined:
      // Session activity dropped to zero without a turn/end: the driver may never have
      // started, so this must not count as success.
      return { outcome: 'failed', to: 'todo', error: '未观察到 turn/end（会话活动归零但无结局）' }
    default: {
      const reason = FAILURE_REASONS[settlement.kind]
      if (reason !== undefined) return { outcome: 'failed', to: 'todo', error: reason }
      // Be conservative for outcomes the host may add later, so none silently counts
      // as success.
      return { outcome: 'failed', to: 'todo', error: `未知结局：${String(settlement.kind)}` }
    }
  }
}

/**
 * Pure function, in place. Only touches `in_progress`: the session may already have
 * moved the card (to review, say), and reverting would overwrite the agent's decision.
 */
export function revertToTodo(task: TaskRecord, now: number): boolean {
  if (task.status !== 'in_progress') return false
  task.status = 'todo'
  task.updatedAt = now
  delete task.claimedBy
  delete task.claimedAt
  return true
}
