/**
 * Draft state, dirty checks and save orchestration for the settings dialog.
 *
 * @module dsh-magica-castboard/client/features/preferences/use-settings-draft
 */
import { useEffect, useState } from 'react'

import { DEFAULT_SETTINGS, type BoardSettings } from '../../../shared/wire.ts'
import type { BoardStore } from '../../data/state/index.ts'
import {
  draftId,
  duplicateTitles,
  nextRowKey,
  sameRecord,
  type AcceptanceDraftRow,
  type RouterStrategyDraft,
  type WorkspaceNoteDraft,
} from './settings-draft.ts'

export function useSettingsDraft(store: BoardStore) {
  const state = store.getSnapshot()
  const settings: BoardSettings = state.settings ?? DEFAULT_SETTINGS
  const [conc, setConc] = useState(String(settings.maxConcurrent))
  const [auto, setAuto] = useState(settings.autoRoute)
  const [portraitOnStart, setPortraitOnStart] = useState(settings.portraitRunOnStart)
  const [comments, setComments] = useState(settings.commentsEnabled)
  const [poll, setPoll] = useState(String(settings.commentPollMs))
  const [report, setReport] = useState(settings.interactionReportEnabled ?? true)
  const [notes, setNotes] = useState<WorkspaceNoteDraft[]>([])
  const [strategies, setStrategies] = useState<RouterStrategyDraft[]>([])
  const [accepts, setAccepts] = useState<AcceptanceDraftRow[]>([])

  useEffect(() => {
    setNotes((state.workspaceNotes ?? []).map(entry => ({ key: nextRowKey(), workspaceId: entry.workspaceId, description: entry.description ?? '' })))
  }, [state.workspaceNotes])
  useEffect(() => {
    setStrategies((state.routerStrategies ?? []).map(entry => ({ key: nextRowKey(), id: entry.id ?? draftId('s'), name: entry.name, text: entry.text })))
  }, [state.routerStrategies])
  useEffect(() => {
    setAccepts((state.acceptanceStrategies ?? []).map(entry => ({ key: nextRowKey(), id: entry.id, title: entry.title, type: entry.type, description: entry.description })))
  }, [state.acceptanceStrategies])

  const parsedConc = Number.parseInt(conc, 10)
  const concValid = Number.isInteger(parsedConc) && parsedConc >= 1 && parsedConc <= 20
  const parsedPoll = Number.parseInt(poll, 10)
  const pollValid = Number.isInteger(parsedPoll) && parsedPoll >= 1000 && parsedPoll <= 3_600_000
  const dupStrategy = duplicateTitles(strategies.map(row => ({ title: row.name })))
  const dupAccept = duplicateTitles(accepts.map(row => ({ title: row.title })))
  const baseDirty = !concValid ? false : parsedConc !== settings.maxConcurrent || auto !== settings.autoRoute || portraitOnStart !== settings.portraitRunOnStart || comments !== settings.commentsEnabled || parsedPoll !== settings.commentPollMs || report !== (settings.interactionReportEnabled ?? true)
  const notesDirty = state.workspaceNotes !== undefined && !sameRecord(
    Object.fromEntries(notes.filter(row => row.workspaceId !== '' && row.description.trim() !== '').map(row => [row.workspaceId, row.description.trim()])),
    Object.fromEntries((state.workspaceNotes ?? []).map(row => [row.workspaceId, row.description ?? ''])),
  )
  const strategyDirty = state.routerStrategies !== undefined && JSON.stringify(strategies.filter(row => row.name.trim() !== '' && row.text.trim() !== '').map(row => ({ id: row.id, name: row.name.trim(), text: row.text.trim() })))
    !== JSON.stringify((state.routerStrategies ?? []).map(row => ({ id: row.id, name: row.name, text: row.text })))
  const acceptDirty = state.acceptanceStrategies !== undefined && JSON.stringify(accepts.filter(row => row.title.trim() !== '' && row.description.trim() !== '').map(row => ({ id: row.id, type: row.type, title: row.title.trim(), description: row.description.trim() })))
    !== JSON.stringify((state.acceptanceStrategies ?? []).map(row => ({ id: row.id, type: row.type, title: row.title, description: row.description })))
  const dirty = concValid && pollValid && dupStrategy.size === 0 && dupAccept.size === 0 && (baseDirty || notesDirty || strategyDirty || acceptDirty)

  const workspaceChoices = state.workspaces.map(workspace => ({ value: workspace.id, label: workspace.title || workspace.path }))
  const unusedWorkspace = state.workspaces.find(workspace => !notes.some(row => row.workspaceId === workspace.id))?.id ?? ''

  const save = (): void => {
    if (!dirty) return
    void (async () => {
      let ok = true
      if (baseDirty) {
        ok = await store.updateSettings({
          ...settings,
          maxConcurrent: parsedConc,
          autoRoute: auto,
          portraitRunOnStart: portraitOnStart,
          commentsEnabled: comments,
          commentPollMs: parsedPoll,
          interactionReportEnabled: report,
        }) && ok
      }
      if (notesDirty) {
        ok = await store.updateNotes(notes
          .filter(row => row.workspaceId !== '' && row.description.trim() !== '')
          .map(row => ({ workspaceId: row.workspaceId, description: row.description.trim() }))) && ok
      }
      if (strategyDirty) {
        ok = await store.updateRouterStrategies(strategies
          .filter(row => row.name.trim() !== '' && row.text.trim() !== '')
          .map(row => ({ id: row.id, name: row.name.trim(), text: row.text.trim() }))) && ok
      }
      if (acceptDirty) {
        ok = await store.updateAcceptance(accepts
          .filter(row => row.title.trim() !== '' && row.description.trim() !== '')
          .map(row => ({ id: row.id, type: row.type, title: row.title.trim(), description: row.description.trim() }))) && ok
      }
      if (ok) store.closeSettings()
    })()
  }

  return {
    state,
    settings,
    conc, setConc,
    auto, setAuto,
    portraitOnStart, setPortraitOnStart,
    comments, setComments,
    poll, setPoll,
    report, setReport,
    notes, setNotes,
    strategies, setStrategies,
    accepts, setAccepts,
    parsedConc,
    concValid,
    parsedPoll,
    pollValid,
    dupStrategy,
    dupAccept,
    dirty,
    workspaceChoices,
    unusedWorkspace,
    save,
  }
}
