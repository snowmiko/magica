/**
 * State for the "new from template" dropdown.
 *
 * @module dsh-magica-castboard/client/features/board/use-board-menu
 */
import { useState } from 'react'

export function useBoardMenu(): { menuOpen: boolean; setMenuOpen: (next: boolean) => void } {
  const [menuOpen, setMenuOpen] = useState(false)
  return { menuOpen, setMenuOpen }
}
