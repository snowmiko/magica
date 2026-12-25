import { Pill, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactNode } from 'react'

import { TEAMWORK_PAGE_KEYS } from './model.ts'
import type { TeamworkPanelPage, TeamworkPanelTranslator } from './types.ts'

export interface TeamworkPanelHeaderProps {
  t: TeamworkPanelTranslator
  role: string | undefined
  page: TeamworkPanelPage
  hideTabs: boolean
  onSelectPage: (page: TeamworkPanelPage) => void
}

export function TeamworkPanelHeader(props: TeamworkPanelHeaderProps): ReactNode {
  return (
    <>
      <div className="dsh-atw-bar">
        <div className="dsh-atw-title-group">
          <h2 className="dsh-atw-page-title">{props.t('teamwork.panel.title')}</h2>
          <Tag tone="neutral">{props.t(`teamwork.panel.role.${props.role ?? 'unknown'}`)}</Tag>
        </div>
        <span style={{ flex: 1 }} />
      </div>
      {props.hideTabs ? null : (
        <div className="dsh-atw-tabsbar" role="tablist" aria-label={props.t('teamwork.panel.title')}>
          {TEAMWORK_PAGE_KEYS.map(key => (
            <Pill
              key={key}
              active={props.page === key}
              role="tab"
              id={`teamwork-tab-${key}`}
              aria-selected={props.page === key}
              aria-controls={`teamwork-panel-${key}`}
              onClick={() => { props.onSelectPage(key) }}
            >
              {props.t(`teamwork.panel.page.${key}`)}
            </Pill>
          ))}
        </div>
      )}
    </>
  )
}
