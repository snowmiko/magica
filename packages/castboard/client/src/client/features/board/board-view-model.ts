/**
 * Derived values for the board page: the selected detail, interaction and dispatch
 * targets, open editors, and the filtered lanes.
 *
 * @module dsh-magica-castboard/client/features/board/board-view-model
 */
import type { BoardState, BoardStore } from '../../data/state/index.ts'
import { visibleIssues, visibleTasks } from '../../data/derive/index.ts'

export function selectBoardView(state: BoardState, store: BoardStore) {
  const live = visibleTasks(state, state.tasks.filter(task => task.trashedAt === undefined))
  return {
    detail: state.selectedId === undefined ? undefined : state.details.get(state.selectedId),
    interactions: state.interactionTarget === undefined ? [] : store.interactionsFor(state.interactionTarget),
    interactionTask: state.interactionTarget === undefined ? undefined : state.tasks.find(task => task.id === state.interactionTarget),
    dispatchTask: state.dispatchTarget === undefined ? undefined : state.tasks.find(task => task.id === state.dispatchTarget),
    editingTask: state.composer.editingId === undefined ? undefined : state.details.get(state.composer.editingId),
    editingIssue: state.issueComposer.editingId === undefined ? undefined : state.issueDetails.get(state.issueComposer.editingId),
    live,
    issues: visibleIssues(state, state.issues),
  }
}
