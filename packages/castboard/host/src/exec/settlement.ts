/**
 * Settlement writer: lands a pure {@link settlePlan} outcome on the ledger in one mutate
 * and emits the collected system comments afterwards.
 *
 * The split is deliberate: the pure rules live in `settlement-plan.ts`, while this module
 * owns the idempotent write. A system comment cannot be written inside mutate (the comment
 * stream is a separate asynchronous file), so the callback collects drafts and the sink is
 * called after the write lands.
 *
 * @module dsh-magica-castboard/host/exec/settlement
 */
import { normalizeBody } from '../rules.ts'
import { anchorOf } from '../pipeline/thread.ts'
import type { TaskStore } from '../ledger/task-store.ts'
import type { SettlePlan } from '../model.ts'
import {
  MAX_FAILED_ATTEMPTS,
  revertToTodo,
  type SystemCommentDraft,
  type SystemCommentSink,
} from './settlement-plan.ts'

export { MAX_FAILED_ATTEMPTS, revertToTodo, settlePlan } from './settlement-plan.ts'
export type { SystemCommentDraft, SystemCommentSink } from './settlement-plan.ts'

/**
 * Idempotent by construction: only records with `outcome === 'running'` are touched, so
 * repeated calls, a late cancellation, and startup reconciliation all converge on the
 * first write. `keepStatus` is for auxiliary rounds: outcome only, no card status, no
 * system comments.
 */
export async function applySettlement(
  store: TaskStore,
  executionId: string,
  sessionId: string | undefined,
  plan: SettlePlan,
  now: number,
  keepStatus = false,
  sink?: SystemCommentSink,
): Promise<boolean> {
  // ① Anchor and comment reads need await, so locate the card before the synchronous
  // mutate callback runs.
  const located = await store.read((ledger) => {
    for (const task of ledger.tasks) {
      if (task.executions.some(execution => execution.id === executionId && execution.outcome === 'running')) {
        return task
      }
    }
    return undefined
  })
  const anchorId = located === undefined ? undefined : anchorOf(located)
  const commented = anchorId !== undefined && sessionId !== undefined && sink?.hasFrom !== undefined
    ? await sink.hasFrom(anchorId, sessionId).catch(() => false)
    : false
  const pending: Array<{ anchorId: string; draft: SystemCommentDraft }> = []

  const written = await store.mutate('execution-recorded', (ledger) => {
    for (const task of ledger.tasks) {
      const execution = task.executions.find(entry => entry.id === executionId)
      if (execution === undefined || execution.outcome !== 'running') continue

      execution.outcome = plan.outcome
      execution.endedAt = now
      if (plan.error !== undefined) execution.error = plan.error.slice(0, 500)
      // The execution record is visible in the details, so this is always a visible change.
      task.updatedAt = now

      // Auxiliary rounds only keep the session working; the card stays put and the
      // execution record carries any failure trace.
      if (keepStatus) return [task]

      const push = (draft: SystemCommentDraft): void => { pending.push({ anchorId: anchorOf(task), draft }) }

      if (plan.to === 'todo') {
        // A user cancellation must not render as "execution failed", so cancellation
        // and failure (including abandonment) use different systemKeys.
        const cancelled = plan.outcome === 'cancelled'
        const reason = plan.error ?? '执行已取消'
        const abandoned = task.status === 'abandoned'
        // Failures must not retry forever: once a card hits the threshold it stops here, otherwise
        // the scheduler floods "start session → fail → back to todo → start again" (observed: a
        // screen full of sessions).
        const failedBefore = task.executions.filter(entry => entry.outcome === 'failed').length
        if (!cancelled && !abandoned && failedBefore >= MAX_FAILED_ATTEMPTS) {
          task.status = 'canceled'
          task.updatedAt = now
          task.updatedBy = { kind: 'system' }
          delete task.claimedBy
          delete task.claimedAt
          push({
            body: normalizeBody(`[系统] 连续失败 ${String(failedBefore)} 次，任务已自动终止：${reason}`),
            systemKey: 'sys.execFailedFinal',
            systemParams: { error: reason, attempts: String(failedBefore) },
            createdAt: now,
          })
          return [task]
        }
        revertToTodo(task, now)
        task.updatedBy = { kind: 'system' }
        if (abandoned) {
          push({
            body: normalizeBody('[系统] 任务已遗弃，本轮执行已停止。'),
            systemKey: 'sys.execStoppedAbandoned',
            createdAt: now,
          })
        } else {
          push({
            body: normalizeBody(cancelled
              ? '[系统] 执行已取消；任务已退回待办。'
              : `[系统] 执行失败：${reason}；任务已退回待办。`),
            systemKey: cancelled ? 'sys.execCancelled' : 'sys.execFailed',
            systemParams: { error: reason },
            createdAt: now,
          })
        }
      } else if (plan.outcome === 'succeeded') {
        delete task.claimedBy
        delete task.claimedAt
        if (task.status === 'in_progress') {
          // The session did not move the card per the handoff protocol; move it to review
          // so it cannot sit in progress forever.
          push({
            body: normalizeBody(commented
              ? '[系统] 执行会话已结束并留有评论，但未移至待验收；系统自动移入待验收。'
              : '[系统] 执行会话已结束，但未按约定提交评论或移至待验收；系统已自动移入待验收，请审查后决定退回或验收。'),
            systemKey: commented ? 'sys.endedWithComment' : 'sys.endedNoHandoff',
            createdAt: now,
          })
          task.status = 'in_review'
          task.updatedAt = now
          task.updatedBy = { kind: 'system' }
        }
      } else {
        // cancelled / failed, but the session already moved the card out of
        // in_progress: release the claim only.
        delete task.claimedBy
        delete task.claimedAt
      }
      return [task]
    }
    return undefined
  })

  // ② Comments are written after the ledger lands. A trace failure must not fail the
  // settlement; the sink takes care of its own errors.
  if (sink !== undefined) {
    for (const item of pending) {
      try {
        await sink.addSystem(item.anchorId, item.draft)
      } catch {
        /* the settlement has already landed */
      }
    }
  }
  return written.changed.length > 0
}
