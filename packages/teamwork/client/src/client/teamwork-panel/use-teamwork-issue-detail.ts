import { useState, type ReactNode } from 'react'

import {
  fetchTeamworkIssueCloudComments,
  fetchTeamworkIssueState,
  postTeamworkIssueComment,
} from './api.ts'
import { mergeTeamworkComments } from './model.ts'
import type {
  TeamworkComment,
  TeamworkIssueDetail,
  TeamworkIssueRow,
} from './types.ts'

export interface TeamworkIssueDetailState {
  issueDetail: TeamworkIssueDetail | undefined
  issueComments: TeamworkComment[]
  issueCommentDraft: string
  issueCommentBusy: boolean
  setIssueCommentDraft: (value: string) => void
  closeIssueDetail: () => void
  openIssue: (issue: TeamworkIssueRow) => Promise<void>
  sendIssueComment: () => Promise<void>
}

export function useTeamworkIssueDetail(
  apiBase: string,
  describeComment: ((comment: TeamworkComment) => { key: string; node: ReactNode } | undefined) | undefined,
  notify: (text: string) => void,
): TeamworkIssueDetailState {
  const [issueDetail, setIssueDetail] = useState<TeamworkIssueDetail | undefined>(undefined)
  const [issueComments, setIssueComments] = useState<TeamworkComment[]>([])
  const [issueCommentDraft, setIssueCommentDraft] = useState('')
  const [issueCommentBusy, setIssueCommentBusy] = useState(false)

  const closeIssueDetail = (): void => { setIssueDetail(undefined) }

  const openIssue = async (issue: TeamworkIssueRow): Promise<void> => {
    setIssueDetail(issue)
    setIssueComments([])
    setIssueCommentDraft('')
    try {
      const [state, cloud] = await Promise.all([
        fetchTeamworkIssueState(apiBase, issue.id),
        fetchTeamworkIssueCloudComments(apiBase, issue.id).catch(() => ({ comments: [] })),
      ])
      const detail = state.issue ?? {}
      const meta = typeof detail['assignerMeta'] === 'string'
        ? (() => { try { return JSON.parse(detail['assignerMeta']) as Record<string, unknown> } catch { return undefined } })()
        : undefined
      setIssueDetail({
        ...issue,
        ...(typeof detail['title'] === 'string' ? { title: detail['title'] } : {}),
        ...(typeof detail['status'] === 'string' ? { status: detail['status'] } : {}),
        ...(typeof detail['urgency'] === 'string' ? { urgency: detail['urgency'] } : {}),
        ...(typeof detail['assignee'] === 'string' ? { assignee: detail['assignee'] } : {}),
        ...(typeof detail['detail'] === 'string' ? { detail: detail['detail'] } : {}),
        ...(typeof detail['createdAt'] === 'string' ? { createdAt: detail['createdAt'] } : {}),
        ...(meta === undefined ? {} : { assignerMeta: meta }),
      })
      setIssueComments(mergeTeamworkComments(describeComment, state.comments ?? [], cloud.comments ?? []))
    } catch { /* row snapshot is enough */ }
  }

  const sendIssueComment = async (): Promise<void> => {
    const target = issueDetail
    const body = issueCommentDraft.trim()
    if (target === undefined || body === '' || issueCommentBusy) return
    setIssueCommentBusy(true)
    try {
      const added = await postTeamworkIssueComment(apiBase, target.id, body)
      setIssueComments(current => mergeTeamworkComments(describeComment, current, [added]))
      setIssueCommentDraft('')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setIssueCommentBusy(false)
    }
  }

  return {
    issueDetail,
    issueComments,
    issueCommentDraft,
    issueCommentBusy,
    setIssueCommentDraft,
    closeIssueDetail,
    openIssue,
    sendIssueComment,
  }
}
