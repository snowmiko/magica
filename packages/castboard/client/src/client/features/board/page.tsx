/**
 * Main board view: toolbar, five lanes, secondary tabs, and the detail drawer mount.
 *
 * @module dsh-magica-castboard/client/features/board/page
 */
import { useEffect } from 'react'

import type { BoardStore } from '../../data/state/index.ts'
import type { Translate } from '../../labels/index.ts'
import { Confirm, useAlert } from '../../kit/index.ts'
import { BoardToolbar } from './board-toolbar.tsx'
import { BoardLanes } from './board-lanes.tsx'
import { selectBoardView } from './board-view-model.ts'
import { useBoard } from './use-board.ts'
import { Inspector } from '../task/drawer.tsx'
import { Composer } from '../task/editor.tsx'
import { IssueComposer } from '../issue/editor.tsx'
import { InteractionDialog } from '../interactions/dialogs.tsx'
import { DiagnosticsSheet } from './diagnostics.tsx'
import { SettingsSheet } from '../preferences/dialog.tsx'
import { DispatchedSheet } from '../issue/dispatched.tsx'
import { DispatchSheet } from '../dispatch/dialog.tsx'
import { TemplateSheet } from '../templates/dialog.tsx'

/** Panel props. */
export interface LanesProps {
  store: BoardStore
  t: Translate
  lang: 'zh' | 'en'
}

/** Main view. */
export function Lanes({ store, t, lang }: LanesProps) {
  const state = useBoard(store)
  const { alert, node: alertNode } = useAlert(t)
  const { detail, interactions, interactionTask, dispatchTask, editingTask, editingIssue, live, issues } = selectBoardView(state, store)

  useEffect(() => {
    if (state.error === undefined || state.error === '') return
    alert(state.error)
  }, [alert, state.error])

  useEffect(() => {
    if (state.selectedId === undefined) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') store.select(undefined)
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }, [store, state.selectedId])

  return (
    <section className="lt-page" data-castboard-board="" data-status={state.status}>
      <BoardToolbar state={state} store={store} t={t} lang={lang} />

      <div
        className="lt-stage"
        onClick={event => {
          if (detail === undefined) return
          const target = event.target as HTMLElement
          if (target.closest('.lt-drawer') !== null) return
          if (target.closest('.lt-tile') !== null) return
          store.select(undefined)
        }}
      >
        <BoardLanes
          state={state}
          store={store}
          t={t}
          lang={lang}
          alert={alert}
          live={live}
          issues={issues}
        />

        {detail !== undefined && (
          <aside className="lt-drawer" role="dialog" aria-label={t('detail.drawer')}>
            <Inspector key={detail.task.id} detail={detail} store={store} t={t} tasks={live} lang={lang} onAlert={alert} />
          </aside>
        )}
      </div>

      {state.composer.open && (state.composer.editingId === undefined || editingTask !== undefined) && (
        <Composer store={store} t={t} lang={lang} task={editingTask?.task} prefill={state.composer.prefill} />
      )}
      {state.issueComposer.open && (state.issueComposer.editingId === undefined || editingIssue !== undefined) && (
        <IssueComposer store={store} t={t} issue={editingIssue?.issue} />
      )}

      {state.abandonTarget !== undefined && (
        <Confirm
          title={t('delete.title')}
          body={t(state.abandonTarget.kind === 'task' ? 'delete.task' : 'delete.issue', { title: state.abandonTarget.title })}
          confirmLabel={t('delete.action')}
          cancelLabel={t('common.cancel')}
          onCancel={() => { store.closeAbandon() }}
          onConfirm={() => { void store.confirmAbandon() }}
        />
      )}

      {interactions.length > 0 && (
        <InteractionDialog
          views={interactions}
          {...(interactionTask === undefined ? {} : { taskTitle: interactionTask.title })}
          store={store}
          t={t}
          onClose={() => { store.closeInteraction() }}
        />
      )}

      {state.diagOpen && <DiagnosticsSheet store={store} t={t} />}
      {state.settingsOpen && <SettingsSheet store={store} t={t} lang={lang} />}
      {state.dispatchedOpen && <DispatchedSheet store={store} t={t} />}
      {dispatchTask !== undefined && <DispatchSheet store={store} task={dispatchTask} t={t} onAlert={alert} />}
      {state.tplManagerOpen && <TemplateSheet store={store} t={t} lang={lang} />}
      {alertNode}
    </section>
  )
}
