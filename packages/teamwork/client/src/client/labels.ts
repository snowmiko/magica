/**
 * Teamwork label lookup tables (column / status / transition / urgency / outcome / trigger), bilingual.
 *
 * Components only look up strings, never concatenate them; missing keys fall back to the raw value (no throw, no undefined).
 *
 * @module dsh-magica-teamwork/client/teamwork-labels
 */

/** Language used by the teamwork label tables. */
export type TeamworkLabelLang = 'zh' | 'en'

/** A bilingual pair of teamwork labels. */
export interface TeamworkBilingual {
  zh: string
  en: string
}

/** Pick the label for the language. */
export function pickTeamworkLabel(text: TeamworkBilingual | undefined, lang: TeamworkLabelLang, fallback = ''): string {
  if (text === undefined) return fallback
  return text[lang] || text.zh || text.en || fallback
}

/** 1) Board columns. */
export const TEAMWORK_COLUMN_LABELS: Record<string, TeamworkBilingual> = {
  todo: { zh: '待办', en: 'To do' },
  in_progress: { zh: '进行中', en: 'In progress' },
  in_review: { zh: '待验收', en: 'In review' },
  done: { zh: '已完成', en: 'Done' },
  canceled: { zh: '已取消', en: 'Canceled' },
  archived: { zh: '已归档', en: 'Archived' },
  abandoned: { zh: '已遗弃', en: 'Abandoned' },
}

/** 2) Status labels (same as columns but used on badges, with shorter wording). */
export const TEAMWORK_STATUS_LABELS: Record<string, TeamworkBilingual> = {
  todo: { zh: '待办', en: 'To do' },
  in_progress: { zh: '进行', en: 'Doing' },
  in_review: { zh: '待验收', en: 'Review' },
  done: { zh: '完成', en: 'Done' },
  canceled: { zh: '取消', en: 'Canceled' },
  archived: { zh: '归档', en: 'Archived' },
  abandoned: { zh: '遗弃', en: 'Abandoned' },
}

/** 3) Transition actions (what the menu shows when dropping on a column). */
export const TEAMWORK_TRANSITION_LABELS: Record<string, TeamworkBilingual> = {
  'todo->in_progress': { zh: '开始执行', en: 'Start' },
  'in_progress->in_review': { zh: '提交验收', en: 'Submit for review' },
  'in_progress->todo': { zh: '退回待办', en: 'Back to todo' },
  'in_review->done': { zh: '验收通过', en: 'Accept' },
  'in_review->todo': { zh: '退回返工', en: 'Send back' },
  '*->canceled': { zh: '取消', en: 'Cancel' },
  '*->archived': { zh: '归档', en: 'Archive' },
  '*->abandoned': { zh: '遗弃', en: 'Abandon' },
}

/** 4) Urgency. */
export const TEAMWORK_URGENCY_LABELS: Record<string, TeamworkBilingual> = {
  urgent: { zh: '紧急', en: 'Urgent' },
  high: { zh: '高', en: 'High' },
  normal: { zh: '普通', en: 'Normal' },
  low: { zh: '低', en: 'Low' },
  relaxed: { zh: '不急', en: 'Relaxed' },
}

/** 5) Execution outcome. */
export const TEAMWORK_OUTCOME_LABELS: Record<string, TeamworkBilingual> = {
  running: { zh: '执行中', en: 'Running' },
  succeeded: { zh: '成功', en: 'Succeeded' },
  failed: { zh: '失败', en: 'Failed' },
  cancelled: { zh: '被取消', en: 'Cancelled' },
}

/** 6) Trigger type. */
export const TEAMWORK_TRIGGER_LABELS: Record<string, TeamworkBilingual> = {
  user: { zh: '手动', en: 'Manual' },
  dispatch: { zh: '派发', en: 'Dispatch' },
  scheduled: { zh: '定时', en: 'Scheduled' },
  acceptance: { zh: '验收', en: 'Acceptance' },
  assist: { zh: '辅助', en: 'Assist' },
  comment: { zh: '评论唤醒', en: 'Comment' },
}

/** Aggregate entry for all six teamwork tables (tests and components take labels from here). */
export const TEAMWORK_LABEL_TABLES = {
  column: TEAMWORK_COLUMN_LABELS,
  status: TEAMWORK_STATUS_LABELS,
  transition: TEAMWORK_TRANSITION_LABELS,
  urgency: TEAMWORK_URGENCY_LABELS,
  outcome: TEAMWORK_OUTCOME_LABELS,
  trigger: TEAMWORK_TRIGGER_LABELS,
} as const

/** Look up a teamwork label; return the key unchanged when missing. */
export function teamworkLabelOf(table: keyof typeof TEAMWORK_LABEL_TABLES, key: string, lang: TeamworkLabelLang): string {
  return pickTeamworkLabel(TEAMWORK_LABEL_TABLES[table][key], lang, key)
}

/** Teamwork transition label: try the exact key first, then the wildcard. */
export function teamworkTransitionLabel(from: string, to: string, lang: TeamworkLabelLang): string {
  const exactKey = `${from}->${to}`
  return teamworkLabelOf('transition', exactKey, lang) === exactKey
    ? teamworkLabelOf('transition', `*->${to}`, lang)
    : teamworkLabelOf('transition', exactKey, lang)
}
