import { Button, IconChevronDownOutlineRegular, Input, Menu } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactNode } from 'react'

import { Empty } from '../ui/primitives.tsx'
import {
  formatTeamworkIssueWhen,
  TEAMWORK_ISSUE_STATUSES,
  teamworkIssueStatusTone,
  teamworkIssueUrgencyTone,
  teamworkStatusLabel,
  teamworkUrgencyLabel,
} from './model.ts'
import type { TeamworkIssueRow, TeamworkPanelTranslator } from './types.ts'

export interface TeamworkIssueBrowserProps {
  t: TeamworkPanelTranslator
  issues: readonly TeamworkIssueRow[]
  keyword: string
  onKeywordChange: (value: string) => void
  status: string
  statusOpen: boolean
  onStatusOpenChange: (open: boolean) => void
  onStatusChange: (status: string) => void
  onOpen: (issue: TeamworkIssueRow) => void
}

export function TeamworkIssueBrowser(props: TeamworkIssueBrowserProps): ReactNode {
  const t = props.t
  return (
    <>
      <div className="dsh-atw-filterrow">
        <Menu
          open={props.statusOpen}
          onClose={() => { props.onStatusOpenChange(false) }}
          selectedId={props.status === '' ? 'all' : props.status}
          onSelect={id => { props.onStatusChange(id === 'all' ? '' : id) }}
          items={[
            { id: 'all', label: t('teamwork.panel.filter.all') },
            ...TEAMWORK_ISSUE_STATUSES.map(status => ({ id: status, label: teamworkStatusLabel(t, status) })),
          ]}
          anchor={(
            <Button variant="outline" size="sm" onClick={() => { props.onStatusOpenChange(!props.statusOpen) }} aria-haspopup="menu">
              {props.status === '' ? t('teamwork.panel.filter.all') : teamworkStatusLabel(t, props.status)}
              <IconChevronDownOutlineRegular size={14} />
            </Button>
          )}
        />
        <Input
          value={props.keyword}
          placeholder={t('teamwork.panel.search.issues')}
          onChange={event => { props.onKeywordChange(event.target.value) }}
          className="dsh-atw-compact-input"
          style={{ width: 200, flex: 'none' }}
        />
      </div>
      {props.issues.length === 0 ? <Empty text={t('teamwork.panel.issues.empty')} /> : (
        <div className="dsh-atw-issue-list">
          {props.issues.map(issue => (
            <div
              className="dsh-atw-issue-row"
              key={issue.id}
              role="button"
              tabIndex={0}
              onClick={() => { props.onOpen(issue) }}
              onKeyDown={event => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                props.onOpen(issue)
              }}
            >
              <div className="dsh-atw-issue-main">
                <div className="dsh-atw-issue-title">{issue.title ?? issue.id.slice(0, 8)}</div>
                <div className="dsh-atw-issue-meta">
                  <span>{issue.id.slice(0, 8)}</span>
                  <span>·</span>
                  <span>{formatTeamworkIssueWhen(issue.updatedAt)}</span>
                </div>
              </div>
              <div className="dsh-atw-issue-chips">
                {issue.urgency === undefined ? null : (
                  <span className="dsh-atw-issue-chip" data-tone={teamworkIssueUrgencyTone(issue.urgency)}>
                    {teamworkUrgencyLabel(t, issue.urgency)}
                  </span>
                )}
                <span className="dsh-atw-issue-chip" data-tone={teamworkIssueStatusTone(issue.status)}>
                  {teamworkStatusLabel(t, issue.status)}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
