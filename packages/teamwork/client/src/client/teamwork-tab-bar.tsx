import { Pill } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactNode } from 'react'

import { resolveTeamworkTabLabel } from './tab-label.ts'
import type { TeamworkPageResolveText, TeamworkPageTranslate } from './teamwork-page-types.ts'
import type { TeamworkTabDefinition } from '../types.ts'

export interface TeamworkTabBarProps {
  tabs: readonly TeamworkTabDefinition[]
  activeId: string | undefined
  t: TeamworkPageTranslate
  resolveText: TeamworkPageResolveText
  onSelect: (id: string) => void
}

export function TeamworkTabBar(props: TeamworkTabBarProps): ReactNode {
  return (
    <div className="dsh-atw-tabsbar" role="tablist" aria-label={props.t('teamwork.panel.title')}>
      {props.tabs.map(tab => (
        <Pill
          key={tab.id}
          active={props.activeId === tab.id}
          role="tab"
          id={`teamwork-client-tab-${tab.id}`}
          data-tab-id={tab.id}
          aria-selected={props.activeId === tab.id}
          aria-controls={`teamwork-client-panel-${tab.id}`}
          onClick={() => { props.onSelect(tab.id) }}
        >
          {resolveTeamworkTabLabel(tab.label, props.t, props.resolveText)}
        </Pill>
      ))}
    </div>
  )
}
