import { Button, IconCloseOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactNode } from 'react'
import {
  formatTeamworkTime,
  teamworkCommentAuthorLabel,
  teamworkIssueStatusTone,
  teamworkIssueUrgencyTone,
  teamworkStatusLabel,
  teamworkUrgencyLabel,
} from './model.ts'
import type {
  TeamworkComment,
  TeamworkIssueDetail,
  TeamworkPanelTranslator,
} from './types.ts'

export interface TeamworkIssueDrawerProps {
  t: TeamworkPanelTranslator
  lang: 'zh' | 'en'
  issueDetail: TeamworkIssueDetail
  issueComments: readonly TeamworkComment[]
  issueCommentDraft: string
  issueCommentBusy: boolean
  describeComment: ((comment: TeamworkComment) => { key: string; node: ReactNode } | undefined) | undefined
  onDraftChange: (value: string) => void
  onClose: () => void
  onSendComment: () => void
}

export function TeamworkIssueDrawer(props: TeamworkIssueDrawerProps): ReactNode {
  const t = props.t
  const issue = props.issueDetail
  return (
    <aside
      className="dsh-atw-drawer dsh-atw-issue-drawer"
      role="dialog"
      aria-modal="true"
      aria-label={issue.title ?? issue.id}
    >
      <header className="dsh-atw-drawer-head">
        <div className="dsh-atw-drawer-title">
          <h2>{issue.title ?? issue.id}</h2>
        </div>
        <Button variant="ghost" size="sm" aria-label={t('teamwork.panel.common.close')} onClick={props.onClose}>
          <IconCloseOutlineRegular size={16} />
        </Button>
      </header>

      <div className="dsh-atw-drawer-body">
        <section className="dsh-atw-drawer-section">
          <div className="dsh-atw-issue-drawer-chips">
            <span className="dsh-atw-issue-chip" data-tone={teamworkIssueStatusTone(issue.status)}>
              {teamworkStatusLabel(t, issue.status)}
            </span>
            {issue.urgency === undefined ? null : (
              <span className="dsh-atw-issue-chip" data-tone={teamworkIssueUrgencyTone(issue.urgency)}>
                {teamworkUrgencyLabel(t, issue.urgency)}
              </span>
            )}
            <span className="dsh-atw-issue-chip" data-tone="muted">{issue.id.slice(0, 8)}</span>
          </div>
          <div className="dsh-atw-kv"><span>{t('teamwork.panel.issue.assignee')}</span><b>{issue.assignee ?? '—'}</b></div>
          <div className="dsh-atw-kv"><span>{t('teamwork.panel.issue.updated')}</span><b>{formatTeamworkTime(issue.updatedAt, props.lang)}</b></div>
          {issue.createdAt === undefined ? null : (
            <div className="dsh-atw-kv"><span>{t('teamwork.panel.issue.created')}</span><b>{formatTeamworkTime(issue.createdAt, props.lang)}</b></div>
          )}
        </section>

        <section className="dsh-atw-drawer-section">
          <h3>{t('teamwork.panel.issue.detail')}</h3>
          <p className="dsh-atw-issue-drawer-text">
            {issue.detail === undefined || issue.detail === ''
              ? t('teamwork.panel.issue.noDetail')
              : issue.detail}
          </p>
        </section>

        <section className="dsh-atw-drawer-section">
          <h3 className="dsh-atw-members-title">
            {t('teamwork.panel.issue.comments')}
            <span>{props.issueComments.length}</span>
          </h3>
          {props.issueComments.length === 0 ? (
            <div className="dsh-atw-drawer-text">{t('teamwork.panel.issue.commentsEmpty')}</div>
          ) : (
            <div className="dsh-atw-issue-comments">
              {props.issueComments.map(comment => {
                const described = props.describeComment?.(comment)
                const author = teamworkCommentAuthorLabel(comment, t)
                return (
                  <div className="dsh-atw-issue-comment" data-system={described === undefined ? undefined : '1'} key={comment.id}>
                    <div className="dsh-atw-issue-comment-meta">
                      <b>{author}</b>
                      <span>{formatTeamworkTime(comment.createdAt, props.lang)}</span>
                    </div>
                    {described === undefined
                      ? <div className="dsh-atw-issue-comment-body">{comment.body}</div>
                      : <div className="dsh-atw-issue-comment-control">{described.node}</div>}
                  </div>
                )
              })}
            </div>
          )}
          <div className="dsh-atw-issue-comment-box">
            <textarea
              className="dsh-atw-issue-comment-input"
              value={props.issueCommentDraft}
              placeholder={t('teamwork.panel.issue.commentPlaceholder')}
              aria-label={t('teamwork.panel.issue.commentPlaceholder')}
              onChange={event => { props.onDraftChange(event.target.value) }}
              onKeyDown={event => {
                if (!(event.ctrlKey || event.metaKey) || event.key !== 'Enter') return
                event.preventDefault()
                props.onSendComment()
              }}
            />
            <Button
              variant="primary"
              size="sm"
              disabled={props.issueCommentBusy || props.issueCommentDraft.trim() === ''}
              onClick={props.onSendComment}
            >
              {t('teamwork.panel.issue.commentSend')}
            </Button>
          </div>
        </section>
      </div>
    </aside>
  )
}
