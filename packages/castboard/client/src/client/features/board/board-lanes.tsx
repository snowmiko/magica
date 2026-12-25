/**
 * Board lanes (planning + the four primary task columns) and drag-to-move handling.
 *
 * @module dsh-magica-castboard/client/features/board/board-lanes
 */
import { IconQuestionOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'

import type { IssueSummary, TaskStatus } from '../../../shared/wire.ts'
import { canTransition, isImSource } from '../../../shared/wire.ts'
import type { TaskSummaryView } from '../../data/index.ts'
import type { BoardState, BoardStore } from '../../data/state/index.ts'
import type { Translate } from '../../labels/index.ts'
import { StatusOrb, Tip } from '../../kit/index.ts'
import { COLUMN_LABEL } from '../../data/derive/index.ts'
import { DRAG_MIME, IssueTile, TaskTile } from './tiles.tsx'
import { SecondaryPage } from './secondary.tsx'

/** Main lanes or the secondary page, depending on the view state. */
export function BoardLanes({ state, store, t, lang, alert, live, issues }: {
  state: BoardState
  store: BoardStore
  t: Translate
  lang: 'zh' | 'en'
  alert: (message: string) => void
  live: readonly TaskSummaryView[]
  issues: readonly IssueSummary[]
}) {
  const startDrop = (status: TaskStatus) => ({
    onDragOver: (event: React.DragEvent<HTMLDivElement>) => {
      if (!event.dataTransfer.types.includes(DRAG_MIME)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      event.currentTarget.dataset.over = 'true'
    },
    onDragLeave: (event: React.DragEvent<HTMLDivElement>) => { delete event.currentTarget.dataset.over },
    onDrop: (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault()
      delete event.currentTarget.dataset.over
      const id = event.dataTransfer.getData(DRAG_MIME)
      if (id === '') return
      const task = state.tasks.find(item => item.id === id)
      if (task === undefined || task.status === status) return
      if (!canTransition(task.status, status)) {
        alert(t('board.dragForbidden', { from: t(COLUMN_LABEL[task.status]), to: t(COLUMN_LABEL[status]) }))
        return
      }
      void store.move(id, status)
    },
  })

  if (state.secondaryOpen) {
    return <SecondaryPage store={store} tasks={state.tasks.filter(task => !isImSource(task.source))} t={t} lang={lang} onAlert={alert} />
  }

  return (
    <div className="lt-lanes">
      <div className="lt-lane lt-lane-issue" key="issue">
        <div className="lt-lane-head">
          <StatusOrb status="issue" />
          {t('issue.column')}
          <span className="lt-count">{issues.length}</span>
          <Tip label={t('issue.dispatchedTitle')}><button type="button" className="lt-textlink" onClick={() => { store.openDispatched() }}>{t('issue.dispatched')}</button></Tip>
        </div>
        <div className="lt-tiles">
          {issues.map(issue => <IssueTile key={issue.issueId} issue={issue} store={store} t={t} />)}
        </div>
      </div>
      {(['todo', 'in_progress', 'in_review', 'done'] as const).map(status => {
        const columnTasks = live.filter(task => task.status === status)
        return (
          <div className="lt-lane" key={status} data-status={status} {...startDrop(status)}>
            <div className="lt-lane-head">
              <StatusOrb status={status} />
              {t(COLUMN_LABEL[status])}
              <span className="lt-count">{columnTasks.length}</span>
              {status === 'in_progress' && (
                <Tip label={t('interaction.openTitle', { n: String(store.interactionCount()) })}>
                  <button
                    type="button"
                    className="lt-inbox-entry"
                    data-on={store.interactionCount() > 0 ? 'true' : undefined}
                    aria-label={t('interaction.openTitle', { n: String(store.interactionCount()) })}
                    onClick={event => { event.stopPropagation(); store.openInteractionInbox() }}
                  >
                    <IconQuestionOutlineRegular size={12} />
                    <span>{t('interaction.open')}</span>
                    {store.interactionCount() > 0 && <span className="lt-inbox-count">{store.interactionCount()}</span>}
                  </button>
                </Tip>
              )}
            </div>
            <div className="lt-tiles">
              {columnTasks.map(task => (
                <TaskTile key={task.id} task={task} store={store} t={t} lang={lang} draggable onAlert={alert} />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
