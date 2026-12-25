import type { ReactNode } from 'react'

import type {
  TeamworkComment,
  TeamworkPanelPage,
  TeamworkPanelTranslator,
} from './types.ts'

export const TEAMWORK_PAGE_KEYS: readonly TeamworkPanelPage[] = [
  'my-projects',
  'my-issues',
  'my-devices',
  'projects',
]

export const TEAMWORK_ISSUE_STATUSES = [
  'pending',
  'accepted',
  'routing',
  'running',
  'success',
  'failed',
  'abandoned',
] as const

/** Fetch a JSON payload from the teamwork panel BFF and unwrap its envelope. */
export async function teamworkRequest<T>(base: string, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  })
  const raw = await response.text()
  let payload: unknown
  try { payload = raw === '' ? undefined : JSON.parse(raw) } catch { payload = raw }
  if (!response.ok) {
    const failure = payload as { message?: unknown; error?: unknown; code?: unknown } | undefined
    const detail = failure?.message ?? failure?.error
    const detailText = typeof detail === 'string'
      ? detail
      : detail === undefined
        ? `HTTP ${String(response.status)}`
        : JSON.stringify(detail)
    throw new Error(typeof failure?.code === 'string' ? `${failure.code}: ${detailText}` : detailText)
  }
  const envelope = payload as { ok?: boolean; value?: T; reason?: string } | undefined
  if (envelope !== undefined && typeof envelope === 'object' && envelope.ok === false) {
    const reason = (envelope as { reason?: unknown }).reason
    throw new Error(typeof reason === 'string' ? reason : reason === undefined ? '请求失败' : JSON.stringify(reason))
  }
  return (envelope !== undefined && typeof envelope === 'object' && 'value' in envelope ? envelope.value : payload) as T
}

export function formatTeamworkTime(value: string | number | undefined, lang: 'zh' | 'en'): string {
  if (value === undefined || value === '') return '—'
  const ms = typeof value === 'number' ? value : Date.parse(value)
  if (!Number.isFinite(ms)) return String(value)
  return new Date(ms).toLocaleString(lang === 'en' ? 'en-US' : 'zh-CN', { hour12: false })
}

export function formatTeamworkIssueWhen(value: string | number | undefined): string {
  if (value === undefined || value === '') return '—'
  const ms = typeof value === 'number' ? value : Date.parse(value)
  if (!Number.isFinite(ms)) return String(value)
  const date = new Date(ms)
  const pad = (part: number): string => String(part).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function teamworkIssueStatusTone(status: string): string {
  if (status === 'success') return 'ok'
  if (status === 'failed') return 'error'
  if (status === 'running') return 'warn'
  if (status === 'accepted') return 'info'
  if (status === 'routing') return 'brand'
  return 'muted'
}

export function teamworkIssueUrgencyTone(urgency: string): string {
  if (urgency === 'urgent') return 'error'
  if (urgency === 'direct') return 'warn'
  if (urgency === 'runtime') return 'brand'
  return 'muted'
}

export function mergeTeamworkComments(
  describe: ((comment: TeamworkComment) => { key: string; node: ReactNode } | undefined) | undefined,
  ...groups: readonly (readonly TeamworkComment[])[]
): TeamworkComment[] {
  const byKey = new Map<string, TeamworkComment>()
  for (const group of groups) {
    for (const comment of group) {
      const key = describe?.(comment)?.key ?? `id:${comment.id}`
      if (key !== '' && !byKey.has(key)) byKey.set(key, comment)
    }
  }
  return [...byKey.values()].sort((left, right) => left.createdAt - right.createdAt)
}

export function teamworkCommentAuthorLabel(
  comment: TeamworkComment,
  t: TeamworkPanelTranslator,
): string {
  if (comment.authorType === 'system') return t('teamwork.panel.issue.commentSystem')
  if (comment.authorType === 'agent') {
    if (comment.role === 'assignee') return t('teamwork.panel.issue.byAssignee')
    if (comment.role === 'assigner') return t('teamwork.panel.issue.byAssigner')
    return t('teamwork.panel.issue.commentAgent')
  }
  if (comment.author !== undefined && comment.author.trim() !== '') return comment.author
  if (comment.role === 'assignee') return t('teamwork.panel.issue.byAssignee')
  if (comment.role === 'assigner') return t('teamwork.panel.issue.byAssigner')
  return t('teamwork.panel.detail.comments.user')
}

export function teamworkStatusLabel(t: TeamworkPanelTranslator, status: string): string {
  return t(`teamwork.panel.status.${status}`)
}

export function teamworkUrgencyLabel(t: TeamworkPanelTranslator, urgency: string): string {
  return t(`teamwork.panel.urgency.${urgency}`)
}
