/**
 * Panel settings dialog: tab navigation around five separately rendered panes.
 *
 * @module dsh-magica-castboard/client/features/preferences/dialog
 */
import { useState } from 'react'

import { ActionButton, Sheet } from '../../kit/index.ts'
import type { BoardStore } from '../../data/state/index.ts'
import type { Translate } from '../../labels/index.ts'
import { useSettingsDraft } from './use-settings-draft.ts'
import type { SettingsTab } from './settings-draft.ts'
import {
  AcceptanceSettingsSection,
  ExecutionSettingsSection,
  PlanningSettingsSection,
  StrategySettingsSection,
  WorkspacesSettingsSection,
} from './settings-sections.tsx'

const TABS: readonly { id: SettingsTab; labelKey: string }[] = [
  { id: 'exec', labelKey: 'settings.tabExec' },
  { id: 'plan', labelKey: 'settings.tabPlan' },
  { id: 'workspaces', labelKey: 'settings.tabWorkspaces' },
  { id: 'strategy', labelKey: 'settings.tabStrategy' },
  { id: 'accept', labelKey: 'settings.tabAccept' },
]

/** Panel settings (left navigation + right content, five pages). */
export function SettingsSheet({ store, t, lang }: { store: BoardStore; t: Translate; lang: 'zh' | 'en' }) {
  const [tab, setTab] = useState<SettingsTab>('exec')
  const draft = useSettingsDraft(store)

  return (
    <Sheet
      open
      onClose={() => { store.closeSettings() }}
      title={t('settings.title')}
      width="wide"
      className="lt-settings"
      footer={(
        <span className="lt-sheet-foot">
          {draft.dirty && <span className="lt-sheet-hint">{t('settings.dirty')}</span>}
          <span className="lt-sheet-buttons">
            <ActionButton onClick={() => { store.closeSettings() }}>{t('common.cancel')}</ActionButton>
            <ActionButton tone="primary" disabled={!draft.dirty} onClick={draft.save}>{t('settings.save')}</ActionButton>
          </span>
        </span>
      )}
    >
      <div className="lt-sheet-body lt-settings-body">
        <nav className="lt-settings-nav">
          {TABS.map(entry => (
            <button
              key={entry.id}
              type="button"
              className="lt-settings-tab"
              data-on={tab === entry.id}
              aria-current={tab === entry.id ? 'true' : undefined}
              onClick={() => { setTab(entry.id) }}
            >
              {t(entry.labelKey)}
            </button>
          ))}
        </nav>
        <div className="lt-settings-pane">
          <ExecutionSettingsSection
            tab={tab}
            t={t}
            conc={draft.conc}
            setConc={draft.setConc}
            concValid={draft.concValid}
            settings={draft.settings}
          />
          <PlanningSettingsSection
            tab={tab}
            t={t}
            auto={draft.auto}
            setAuto={draft.setAuto}
            comments={draft.comments}
            setComments={draft.setComments}
            poll={draft.poll}
            setPoll={draft.setPoll}
            pollValid={draft.pollValid}
            parsedPoll={draft.parsedPoll}
            report={draft.report}
            setReport={draft.setReport}
          />
          <WorkspacesSettingsSection
            tab={tab}
            t={t}
            state={draft.state}
            notes={draft.notes}
            setNotes={draft.setNotes}
            workspaceChoices={draft.workspaceChoices}
            unusedWorkspace={draft.unusedWorkspace}
            portraitOnStart={draft.portraitOnStart}
            setPortraitOnStart={draft.setPortraitOnStart}
            store={store}
          />
          <StrategySettingsSection
            tab={tab}
            t={t}
            state={draft.state}
            strategies={draft.strategies}
            setStrategies={draft.setStrategies}
            dupStrategy={draft.dupStrategy}
          />
          <AcceptanceSettingsSection
            tab={tab}
            t={t}
            state={draft.state}
            accepts={draft.accepts}
            setAccepts={draft.setAccepts}
            dupAccept={draft.dupAccept}
          />
        </div>
      </div>
      {/* lang is only for future localization of strategy titles; keep the reference to avoid unused warnings. */}
      <span hidden>{lang}</span>
    </Sheet>
  )
}
