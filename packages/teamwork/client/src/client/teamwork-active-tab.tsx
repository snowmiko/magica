import type { ReactNode } from 'react'

import type { TeamworkPageResolveText, TeamworkPageTranslate } from './teamwork-page-types.ts'
import type { TeamworkTabDefinition } from '../types.ts'

export interface TeamworkActiveTabProps {
  tab: TeamworkTabDefinition
  t: TeamworkPageTranslate
  resolveText: TeamworkPageResolveText
}

export function TeamworkActiveTab(props: TeamworkActiveTabProps): ReactNode {
  const ActiveComponent = props.tab.component
  let injected: Record<string, unknown> = {}
  try {
    injected = props.tab.inject?.() ?? {}
  } catch {
    injected = {}
  }
  return <ActiveComponent {...injected} t={props.t} resolveText={props.resolveText} />
}
