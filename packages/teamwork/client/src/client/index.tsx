import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots'

import { createTeamworkClientService } from './tab-service.ts'
import { TeamworkClientPage } from './teamwork-page.tsx'
import { TeamworkIcon } from './teamwork-icon.tsx'
import { TeamworkPanel, type TeamworkPanelPage } from './teamwork-panel.tsx'
import { UI_CSS } from './ui-css.ts'
import { teamworkPanelEn } from './panel-labels.en.ts'
import { teamworkPanelZh } from './panel-labels.zh.ts'
import type { TeamworkClientService, TeamworkTabDefinition } from '../types.ts'

export const name = '@meiyukichan/dsh-magica-teamwork-client/client'
export const inject = ['slots', 'locale'] as const

const TEAMWORK_LOCALE_NAMESPACE = 'teamwork.client'

interface SlotsFace {
  inject(key: string, callback: () => (() => void)): (() => void) | void
  register(options: Record<string, unknown>, component: unknown): () => void
}
interface LocaleFace {
  register(ns: string, dictionaries: Record<string, Record<string, string>>): () => void
  bind(ns: string): (key: string, params?: Record<string, string | number>) => string
  resolveText(text: string | Readonly<Record<string, string>>): string
}
interface Ctx {
  slots: SlotsFace
  locale: LocaleFace
  provide(name: string, value: unknown): void
  effect(callback: () => () => void, label?: string): void
}

function resolveTeamworkClientLang(): 'zh' | 'en' {
  try {
    return document.documentElement.lang.toLowerCase().startsWith('en') ? 'en' : 'zh'
  } catch {
    return 'zh'
  }
}

function installTeamworkClientStyles(): () => void {
  if (typeof document === 'undefined') return () => undefined
  const id = 'dsh-magica-teamwork-client'
  const existing = document.getElementById(id)
  if (existing !== null) return () => { existing.remove() }
  const style = document.createElement('style')
  style.id = id
  style.dataset.plugin = '@meiyukichan/dsh-magica-teamwork-client'
  style.textContent = UI_CSS
  document.head.appendChild(style)
  return () => { style.remove() }
}

export function apply(ctx: Context): void {
  const clientCtx = ctx as unknown as Ctx
  const translate = clientCtx.locale.bind(TEAMWORK_LOCALE_NAMESPACE)
  const resolveText = (text: string | Readonly<Record<string, string>>): string => clientCtx.locale.resolveText(text)
  const tabService = createTeamworkClientService()
  clientCtx.provide('magicaTeamworkClient', tabService)
  clientCtx.effect(
    () => clientCtx.locale.register(TEAMWORK_LOCALE_NAMESPACE, { zh: teamworkPanelZh, en: teamworkPanelEn }),
    'dsh-magica-teamwork-client:locale',
  )
  clientCtx.effect(() => installTeamworkClientStyles(), 'dsh-magica-teamwork-client:styles')

  const registerPanelTab = (
    id: string,
    order: number,
    labelKey: string,
    page: TeamworkPanelPage,
  ): (() => void) => tabService.registerTab({
    id,
    order,
    label: { key: labelKey },
    component: (props) => (
      <TeamworkPanel
        {...props}
        t={translate}
        lang={resolveTeamworkClientLang()}
        apiBase="/api/teamwork/panel"
        activePage={page}
        hideTabs
        hideHeader
      />
    ),
  })

  clientCtx.effect(() => {
    const disposers = [
      registerPanelTab('my-projects', 10, 'teamwork.panel.page.my-projects', 'my-projects'),
      registerPanelTab('my-issues', 20, 'teamwork.panel.page.my-issues', 'my-issues'),
      registerPanelTab('my-devices', 30, 'teamwork.panel.page.my-devices', 'my-devices'),
      registerPanelTab('projects', 40, 'teamwork.panel.page.projects', 'projects'),
    ]
    return () => { for (const dispose of disposers) dispose() }
  }, 'dsh-magica-teamwork-client:builtin-tabs')

  clientCtx.slots.inject('sidebar.panellist', () =>
    clientCtx.slots.register(
      {
        name: 'sidebar.panellist',
        id: 'teamwork',
        order: 41,
        label: () => translate('teamwork.panel.entry.label'),
      },
      TeamworkIcon,
    ),
  )
  clientCtx.slots.inject('main', () =>
    clientCtx.slots.register(
      {
        name: 'main',
        key: 'teamwork',
        locale: TEAMWORK_LOCALE_NAMESPACE,
        inject: () => ({ service: tabService, t: translate, resolveText }),
      },
      TeamworkClientPage,
    ),
  )
}

export type { TeamworkClientService, TeamworkTabDefinition }
