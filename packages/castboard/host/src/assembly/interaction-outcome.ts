/**
 * Mapping of spellbook interaction events to the castboard protocol outcome.
 *
 * @module dsh-magica-castboard/host/assembly/interaction-outcome
 */
import type { InteractionOutcome } from '../exec/interactions.ts'

/** Shape of spellbook's `magica/interaction-changed` payload (kept structural). */
export interface InteractionChangedEvent {
  action: string
  item: { id: string; kind: 'approval' | 'question' }
  outcome?: string
}

/**
 * Map the raw removal reason to the protocol outcome.
 *
 * Approval values are `ApprovalOutcome`; question values are the event suffix
 * (`answered` / `cancelled` / `aborted`).
 */
export function outcomeOfInteractionChange(change: InteractionChangedEvent): InteractionOutcome {
  if (change.action !== 'removed') return 'unknown'
  const raw = change.outcome
  if (change.item.kind === 'approval') {
    if (raw === 'allowed-once' || raw === 'rejected') return 'answered'
    if (raw === 'cancelled' || raw === 'unavailable') return 'cancelled'
    return 'unknown'
  }
  if (raw === 'answered') return 'answered'
  if (raw === 'cancelled' || raw === 'aborted') return 'cancelled'
  return 'unknown'
}
