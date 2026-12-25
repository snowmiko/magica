/**
 * Human-readable rendering and argument normalization helpers for the task tool set.
 *
 * @module dsh-magica-castboard/host/tools/task-render
 */
import { nextCronRunAtOrUndefined } from '../dispatch/cron.ts'
import { checklistProgress, isClaimedBy } from '../ledger/task-derive.ts'
import type { ChecklistItem, TaskRecord, TaskSummary } from '../model.ts'
import { newChecklistItemId } from '../rules.ts'

/**
 * One line per card, with id / status / urgency / project first — that is what the model scans for.
 */
export function taskLine(task: TaskSummary): string {
  const parts = [
    `- ${task.id} [${task.status}] · ${task.urgency} · 项目 ${task.workspaceId}`,
    `「${task.title}」`,
  ]
  if (task.blocked) parts.push('·受阻')
  if (task.executionMode === 'scheduled') parts.push('·定时')
  if (task.checklist !== undefined && task.checklist.total > 0) {
    parts.push(`·清单${String(task.checklist.done)}/${String(task.checklist.total)}`)
  }
  if (task.lastExecutionOutcome !== undefined) parts.push(`·上次执行${task.lastExecutionOutcome}`)
  if (task.trashed) parts.push('·已删除')
  return parts.join(' ')
}

export function commentAuthor(comment: { authorType: string; threadId?: string }): string {
  if (comment.authorType === 'system') return 'system'
  if (comment.threadId !== undefined && comment.threadId !== '') return `agent ${comment.threadId.slice(0, 24)}`
  return 'user'
}

/**
 * The executor one run actually used, plus the requested alias when they differ.
 *
 * `agent` is the canonical id the registry resolved; `requestedAgent` is what the card asked
 * for. They differ only after a fallback, and that difference is what a reader needs — the
 * card can say "claude" while the run was done by the default executor.
 *
 * @param execution - One execution record.
 * @returns A fragment to append to the execution line, or '' when no executor is known.
 */
export function executorNote(execution: TaskRecord['executions'][number]): string {
  const executed = execution.agent
  if (executed === undefined) return ''
  if (execution.agentFallback !== true || execution.requestedAgent === undefined) {
    return ` ·执行 agent: ${executed}`
  }
  return ` ·执行 agent: ${executed}（请求 ${execution.requestedAgent}，未安装已回退）`
}

export function taskDetail(task: TaskRecord, now: number, comments: readonly { body: string; createdAt: number; authorType: string; threadId?: string; systemKey?: string }[]): string {
  const lines: string[] = [
    `任务 ${task.id} 「${task.title}」`,
    `状态: ${task.status} · 紧急度: ${task.urgency} · 项目: ${task.workspaceId}${task.blocked ? ' · 受阻' : ''}`,
    // The executor works somewhere concrete; without this the reader has to guess from the
    // workspace id, and an issue's cwd and a task's cwd are not always the same.
    ...(task.cwd === undefined ? [] : [`工作目录: ${task.cwd}`]),
    `执行方式: ${task.execution.mode}${task.execution.cron !== undefined ? ` cron=${task.execution.cron}` : ''}`,
  ]
  const holder = isClaimedBy(task)
  if (holder !== undefined) lines.push(`认领: agent ${holder.slice(0, 24)}（持有期间其他会话不可移动）`)
  if (task.execution.cron !== undefined) {
    const next = nextCronRunAtOrUndefined(task.execution.cron, now)
    if (next !== undefined) lines.push(`下次触发: ${new Date(next).toISOString()}`)
  }
  if (task.model !== undefined) lines.push(`固定模型: ${task.model.provider}/${task.model.model}`)
  if (task.presetId !== undefined) lines.push(`执行 preset: ${task.presetId}`)
  if (task.permission !== undefined) lines.push(`执行权限: ${task.permission}`)
  lines.push(`描述: ${task.detail.length > 0 ? task.detail : '（无）'}`)
  if (task.tags !== undefined && task.tags.length > 0) lines.push(`标签: ${task.tags.join(' / ')}`)
  // Zero counts are stated rather than omitted: an absent section reads as "not loaded" and
  // has already led executors to report an empty checklist or strategy set that was not empty.
  const progress = checklistProgress(task)
  lines.push(`验收清单 (${String(progress.done)}/${String(progress.total)}):`)
  if (task.checklist === undefined || task.checklist.length === 0) {
    lines.push('  （无）')
  } else {
    task.checklist.forEach((item, index) => {
      const mark = item.checked ? '☑' : '☐'
      const who = item.checkedBy === undefined
        ? ''
        : item.checkedBy === 'user' ? ' ·用户勾选' : ` ·agent ${item.checkedBy.slice(0, 24)}勾选`
      const note = item.note !== undefined ? ` ·证据: ${item.note}` : ''
      lines.push(`  ${mark} [${String(index + 1)}] ${item.text}${who}${note} id=${item.id}`)
    })
  }
  const strategies = task.acceptanceStrategies ?? []
  lines.push(`验收策略 (${String(strategies.length)}):`)
  if (strategies.length === 0) {
    lines.push('  （无）')
  } else {
    for (const strategy of strategies) {
      lines.push(`  - [${strategy.type}] ${strategy.title}${strategy.description === '' ? '' : ` — ${strategy.description}`} id=${strategy.id}`)
    }
  }
  if (comments.length > 0) {
    lines.push(`评论 (${String(comments.length)}):`)
    for (const comment of comments) {
      lines.push(`  - [${commentAuthor(comment)} ${new Date(comment.createdAt).toISOString()}] ${comment.body}`)
    }
  } else {
    lines.push('评论: 无')
  }
  if (task.executions.length > 0) {
    lines.push(`执行记录 (${String(task.executions.length)}):`)
    for (const execution of task.executions) {
      const at = execution.startedAt !== undefined ? new Date(execution.startedAt).toISOString() : '?'
      const report = execution.report !== undefined ? ' [已交报告]' : ''
      const error = execution.error !== undefined ? ` 错误: ${execution.error}` : ''
      lines.push(`  - [${execution.trigger} ${at}] ${execution.outcome}${report}${executorNote(execution)}${error}`)
    }
  } else {
    lines.push('执行记录: 无')
  }
  const updatedBy = task.updatedBy.kind === 'agent'
    ? `agent ${String(task.updatedBy.sessionId ?? '').slice(0, 24)}`
    : task.updatedBy.kind === 'system' ? 'system' : 'user'
  lines.push(`更新: ${new Date(task.updatedAt).toISOString()} 由 ${updatedBy}`)
  return lines.join('\n')
}

export function toChecklistRows(items: readonly unknown[]): unknown[] {
  return items.map(item => (typeof item === 'string' ? { text: item } : item))
}

/**
 * Make the ids of one batch of checklist items collision-free.
 *
 * `itemId` is the only handle for checking or unchecking an item, and a duplicate id makes the
 * operation land on the wrong one. Ids supplied with the arguments are kept when possible and are
 * re-minted when they collide with an existing item or a sibling in the same batch.
 */
export function uniqueChecklistIds(items: ChecklistItem[], reserved: ReadonlySet<string>): ChecklistItem[] {
  const seen = new Set(reserved)
  for (const item of items) {
    if (!seen.has(item.id)) {
      seen.add(item.id)
      continue
    }
    let id = newChecklistItemId()
    while (seen.has(id)) id = newChecklistItemId()
    item.id = id
    seen.add(id)
  }
  return items
}
