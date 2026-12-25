/**
 * Content panes for the five settings tabs.
 *
 * @module dsh-magica-castboard/client/features/preferences/settings-sections
 */
import { IconTrashOutlineRegular, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { useState } from 'react'

import type { BoardSettings } from '../../../shared/wire.ts'
import { ActionButton, Dropdown } from '../../kit/index.ts'
import type { BoardState } from '../../data/state/index.ts'
import type { BoardStore } from '../../data/state/index.ts'
import type { Translate } from '../../labels/index.ts'
import {
  draftId,
  nextRowKey,
  normalizeTitle,
  type AcceptanceDraftRow,
  type RouterStrategyDraft,
  type SettingsTab,
  type WorkspaceNoteDraft,
} from './settings-draft.ts'

/** Concurrency limit page. */
export function ExecutionSettingsSection({ tab, t, conc, setConc, concValid, settings }: {
  tab: SettingsTab
  t: Translate
  conc: string
  setConc: (value: string) => void
  concValid: boolean
  settings: BoardSettings
}) {
  return (
    <section className="lt-settings-section" hidden={tab !== 'exec'}>
      <h4>{t('settings.concHeading')}</h4>
      <div className="lt-conc-row">
        <input
          className="lt-conc"
          type="number"
          min={1}
          max={20}
          step={1}
          value={conc}
          aria-label={t('settings.concHeading')}
          data-invalid={concValid ? undefined : 'true'}
          onChange={event => { setConc(event.target.value) }}
        />
        <span className="lt-conc-hint">
          {concValid ? t('settings.concHint', { min: '1', max: '20', def: '3' }) : t('settings.concInvalid', { min: '1', max: '20' })}
        </span>
      </div>
      <span className="lt-note">{t('settings.concCurrent', { current: String(settings.maxConcurrent) })}</span>
    </section>
  )
}

/** Planning, comment channel and interaction reporting page. */
export function PlanningSettingsSection({ tab, t, auto, setAuto, comments, setComments, poll, setPoll, pollValid, parsedPoll, report, setReport }: {
  tab: SettingsTab
  t: Translate
  auto: boolean
  setAuto: (value: boolean) => void
  comments: boolean
  setComments: (value: boolean) => void
  poll: string
  setPoll: (value: string) => void
  pollValid: boolean
  parsedPoll: number
  report: boolean
  setReport: (value: boolean) => void
}) {
  return (
    <section className="lt-settings-section" hidden={tab !== 'plan'}>
      <h4>{t('settings.autoHeading')}</h4>
      <label className="lt-toggle">
        <input type="checkbox" checked={auto} onChange={event => { setAuto(event.target.checked) }} />
        <span>{auto ? t('settings.autoOn') : t('settings.autoOff')}</span>
      </label>
      <span className="lt-note">{t('settings.autoHint')}</span>

      <h4>{t('settings.commentsHeading')}</h4>
      <label className="lt-toggle">
        <input type="checkbox" checked={comments} onChange={event => { setComments(event.target.checked) }} />
        <span>{comments ? t('settings.commentsOn') : t('settings.commentsOff')}</span>
      </label>
      <span className="lt-note">{t('settings.commentsHint')}</span>
      <div className="lt-inline-field">
        <label htmlFor="lt-comment-poll">{t('settings.commentsInterval')}</label>
        <Input id="lt-comment-poll" className="lt-input" value={poll} disabled={!comments} onChange={event => { setPoll(event.target.value) }} />
        <span className="lt-note" data-tone={pollValid ? undefined : 'bad'}>
          {pollValid ? t('settings.commentsIntervalNote', { ms: String(parsedPoll) }) : t('settings.commentsIntervalInvalid', { min: '1000', max: '3600000' })}
        </span>
      </div>

      <h4>{t('settings.interactionReportHeading')}</h4>
      <label className="lt-toggle">
        <input type="checkbox" checked={report} onChange={event => { setReport(event.target.checked) }} />
        <span>{report ? t('settings.interactionReportOn') : t('settings.interactionReportOff')}</span>
      </label>
      <span className="lt-note">{t('settings.interactionReportHint')}</span>
    </section>
  )
}

/** Workspace guidance and portrait refresh page. */
export function WorkspacesSettingsSection({ tab, t, state, notes, setNotes, workspaceChoices, unusedWorkspace, portraitOnStart, setPortraitOnStart, store }: {
  tab: SettingsTab
  t: Translate
  state: BoardState
  notes: readonly WorkspaceNoteDraft[]
  setNotes: (updater: (current: WorkspaceNoteDraft[]) => WorkspaceNoteDraft[]) => void
  workspaceChoices: readonly { value: string; label: string }[]
  unusedWorkspace: string
  portraitOnStart: boolean
  setPortraitOnStart: (value: boolean) => void
  store: BoardStore
}) {
  const [portraitBusy, setPortraitBusy] = useState(false)
  const [portraitNote, setPortraitNote] = useState('')

  return (
    <section className="lt-settings-section" hidden={tab !== 'workspaces'}>
      <h4>{t('settings.wsHeading')}</h4>
      <span className="lt-note">{t('settings.wsHint')}</span>
      {state.workspaceNotes === undefined
        ? <span className="lt-note">{t('settings.wsLoading')}</span>
        : (
            <>
              <div className="lt-settings-rows">
                {notes.length === 0
                  ? <span className="lt-note">{t('settings.wsEmpty')}</span>
                  : notes.map((row, index) => (
                      <div className="lt-settings-row" key={row.key}>
                        <Dropdown
                          label={t('settings.wsProject')}
                          dataId={`workspace-note-${String(index)}`}
                          value={row.workspaceId}
                          choices={workspaceChoices}
                          onChange={value => { setNotes(current => current.map(item => (item.key === row.key ? { ...item, workspaceId: value } : item))) }}
                          emptyLabel={t('form.projectEmpty')}
                        />
                        <input
                          className="lt-native lt-settings-desc"
                          value={row.description}
                          maxLength={2000}
                          placeholder={t('settings.wsDesc')}
                          aria-label={t('settings.wsDescAria')}
                          onChange={event => { setNotes(current => current.map(item => (item.key === row.key ? { ...item, description: event.target.value } : item))) }}
                        />
                        <ActionButton tone="danger" tooltip={t('settings.rowRemove')} onClick={() => { setNotes(current => current.filter(item => item.key !== row.key)) }}>
                          <IconTrashOutlineRegular size={14} />
                        </ActionButton>
                      </div>
                    ))}
              </div>
              <span className="lt-add-row">
                <ActionButton tooltip={t('settings.rowAddTitle')} onClick={() => { setNotes(current => [...current, { key: nextRowKey(), workspaceId: unusedWorkspace, description: '' }]) }}>{t('settings.rowAdd')}</ActionButton>
              </span>
            </>
          )}

      <h4>{t('settings.portraitHeading')}</h4>
      <label className="lt-toggle">
        <input type="checkbox" checked={portraitOnStart} onChange={event => { setPortraitOnStart(event.target.checked) }} />
        <span>{portraitOnStart ? t('settings.portraitOnStartOn') : t('settings.portraitOnStartOff')}</span>
      </label>
      <span className="lt-note">{t('settings.portraitOnStartHint')}</span>
      <span className="lt-note">{t('settings.portraitHint')}</span>
      <span className="lt-inline-field">
        <ActionButton
          tooltip={t('settings.portraitRefreshTitle')}
          disabled={portraitBusy}
          onClick={() => {
            setPortraitBusy(true)
            setPortraitNote('')
            void store.refreshPortraits().then(reset => {
              setPortraitNote(reset === undefined ? t('settings.portraitFailed') : t('settings.portraitDone'))
            }).finally(() => { setPortraitBusy(false) })
          }}
        >
          {portraitBusy ? t('settings.portraitBusy') : t('settings.portraitRefresh')}
        </ActionButton>
        {portraitNote !== '' && <span className="lt-note">{portraitNote}</span>}
      </span>
    </section>
  )
}

/** Router strategy page. */
export function StrategySettingsSection({ tab, t, state, strategies, setStrategies, dupStrategy }: {
  tab: SettingsTab
  t: Translate
  state: BoardState
  strategies: readonly RouterStrategyDraft[]
  setStrategies: (updater: (current: RouterStrategyDraft[]) => RouterStrategyDraft[]) => void
  dupStrategy: ReadonlySet<string>
}) {
  return (
    <section className="lt-settings-section" hidden={tab !== 'strategy'}>
      <h4>{t('settings.strategyHeading')}</h4>
      <span className="lt-note">{t('settings.strategyHint')}</span>
      {state.routerStrategies === undefined
        ? <span className="lt-note">{t('settings.strategyLoading')}</span>
        : (
            <>
              <div className="lt-settings-rows">
                {strategies.length === 0
                  ? <span className="lt-note">{t('settings.strategyEmpty')}</span>
                  : strategies.map(row => (
                      <div className="lt-settings-row lt-settings-row-text" key={row.key}>
                        <input
                          className="lt-native lt-settings-title"
                          value={row.name}
                          maxLength={120}
                          placeholder={t('settings.strategyTitle')}
                          aria-label={t('settings.strategyTitleAria')}
                          data-invalid={dupStrategy.has(normalizeTitle(row.name.trim())) ? 'true' : undefined}
                          onChange={event => { setStrategies(current => current.map(item => (item.key === row.key ? { ...item, name: event.target.value } : item))) }}
                        />
                        <textarea
                          className="lt-textarea lt-settings-text"
                          rows={3}
                          value={row.text}
                          maxLength={2000}
                          placeholder={t('settings.strategyDesc')}
                          aria-label={t('settings.strategyDescAria')}
                          onChange={event => { setStrategies(current => current.map(item => (item.key === row.key ? { ...item, text: event.target.value } : item))) }}
                        />
                        <ActionButton tone="danger" tooltip={t('settings.rowRemove')} onClick={() => { setStrategies(current => current.filter(item => item.key !== row.key)) }}>
                          <IconTrashOutlineRegular size={14} />
                        </ActionButton>
                      </div>
                    ))}
              </div>
              {dupStrategy.size > 0 && <span className="lt-note" data-tone="bad">{t('settings.strategyDup')}</span>}
              <span className="lt-add-row">
                <ActionButton tooltip={t('settings.rowAddTitle')} onClick={() => { setStrategies(current => [...current, { key: nextRowKey(), id: draftId('s'), name: '', text: '' }]) }}>{t('settings.rowAdd')}</ActionButton>
              </span>
            </>
          )}
    </section>
  )
}

/** Acceptance strategy page. */
export function AcceptanceSettingsSection({ tab, t, state, accepts, setAccepts, dupAccept }: {
  tab: SettingsTab
  t: Translate
  state: BoardState
  accepts: readonly AcceptanceDraftRow[]
  setAccepts: (updater: (current: AcceptanceDraftRow[]) => AcceptanceDraftRow[]) => void
  dupAccept: ReadonlySet<string>
}) {
  return (
    <section className="lt-settings-section" hidden={tab !== 'accept'}>
      <h4>{t('settings.acceptHeading')}</h4>
      <span className="lt-note">{t('settings.acceptHint')}</span>
      {state.acceptanceStrategies === undefined
        ? <span className="lt-note">{t('settings.acceptLoading')}</span>
        : (
            <>
              <div className="lt-settings-rows">
                {accepts.length === 0
                  ? <span className="lt-note">{t('settings.acceptEmpty')}</span>
                  : accepts.map((row, index) => (
                      <div className="lt-settings-row" key={row.key}>
                        <input
                          className="lt-native lt-settings-title"
                          value={row.title}
                          maxLength={80}
                          placeholder={t('settings.acceptTitle')}
                          aria-label={t('settings.acceptTitleAria')}
                          data-invalid={dupAccept.has(normalizeTitle(row.title.trim())) ? 'true' : undefined}
                          onChange={event => { setAccepts(current => current.map(item => (item.key === row.key ? { ...item, title: event.target.value } : item))) }}
                        />
                        <Dropdown
                          label={t('settings.acceptTypeAria')}
                          dataId={`accept-type-${String(index)}`}
                          triggerClass="lt-settings-kind"
                          value={row.type}
                          choices={[
                            { value: 'close', label: t('settings.acceptTypeClose') },
                            { value: 'issue', label: t('settings.acceptTypeIssue') },
                          ]}
                          onChange={value => { setAccepts(current => current.map(item => (item.key === row.key ? { ...item, type: value as 'issue' | 'close' } : item))) }}
                        />
                        <input
                          className="lt-native lt-settings-desc"
                          value={row.description}
                          maxLength={4000}
                          placeholder={t('settings.acceptDesc')}
                          aria-label={t('settings.acceptDescAria')}
                          onChange={event => { setAccepts(current => current.map(item => (item.key === row.key ? { ...item, description: event.target.value } : item))) }}
                        />
                        <ActionButton tone="danger" tooltip={t('settings.rowRemove')} onClick={() => { setAccepts(current => current.filter(item => item.key !== row.key)) }}>
                          <IconTrashOutlineRegular size={14} />
                        </ActionButton>
                      </div>
                    ))}
              </div>
              {dupAccept.size > 0 && <span className="lt-note" data-tone="bad">{t('settings.strategyDup')}</span>}
              <span className="lt-add-row">
                <ActionButton tooltip={t('settings.rowAddTitle')} onClick={() => { setAccepts(current => [...current, { key: nextRowKey(), id: draftId('a'), title: '', type: 'close', description: '' }]) }}>{t('settings.rowAdd')}</ActionButton>
              </span>
            </>
          )}
    </section>
  )
}
