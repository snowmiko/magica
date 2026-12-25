/**
 * Subscribe a React component to the board snapshot.
 *
 * @module dsh-magica-castboard/client/features/board/use-board
 */
import { useSyncExternalStore } from 'react'

import type { BoardState, BoardStore } from '../../data/state/index.ts'

export function useBoard(store: BoardStore): BoardState {
  return useSyncExternalStore(
    listener => store.subscribe(listener),
    () => store.getSnapshot(),
  )
}
