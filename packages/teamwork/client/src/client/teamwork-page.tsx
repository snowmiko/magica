import { useEffect, useSyncExternalStore, useState, type ReactNode } from 'react'
import { Tag } from '@deepseek-ai/dsh-client-ui-primitives'

import { TeamworkActiveTab } from './teamwork-active-tab.tsx'
import { TeamworkTabBar } from './teamwork-tab-bar.tsx'
import { fetchTeamworkAuth } from './teamwork-panel/api.ts'
import type { TeamworkClientPageProps } from './teamwork-page-types.ts'

export type { TeamworkClientPageProps }

export function TeamworkClientPage(props: TeamworkClientPageProps): ReactNode {
  const tabs = useSyncExternalStore(props.service.subscribe, props.service.listTabs, props.service.listTabs)
  const [activeId, setActiveId] = useState<string | undefined>(undefined)
  const [globalRole, setGlobalRole] = useState<string | undefined>(undefined)
  const active = tabs.find(tab => tab.id === activeId) ?? tabs[0]

  useEffect(() => {
    let cancelled = false
    void fetchTeamworkAuth('/api/teamwork/panel').then(auth => {
      if (!cancelled) setGlobalRole(auth?.globalRole)
    }).catch(() => undefined)
    return () => { cancelled = true }
  }, [])

  return (
    <div className="dsh-atw-root dsh-atw-page" style={{ height: '100%', minHeight: 0 }}>
      <div className="dsh-atw-bar">
        <div className="dsh-atw-title-group">
          <h2 className="dsh-atw-page-title">{props.t('teamwork.panel.title')}</h2>
          <Tag tone="neutral">{props.t(`teamwork.panel.role.${globalRole ?? 'unknown'}`)}</Tag>
        </div>
      </div>
      <TeamworkTabBar
        tabs={tabs}
        activeId={active?.id}
        t={props.t}
        resolveText={props.resolveText}
        onSelect={setActiveId}
      />
      <div
        id={active === undefined ? undefined : `teamwork-client-panel-${active.id}`}
        role="tabpanel"
        style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
      >
        {active === undefined ? null : (
          <TeamworkActiveTab key={active.id} tab={active} t={props.t} resolveText={props.resolveText} />
        )}
      </div>
    </div>
  )
}
