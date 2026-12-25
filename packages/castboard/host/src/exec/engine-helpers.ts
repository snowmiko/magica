/**
 * Pure helpers for the execution engine: session retention rules, context message
 * construction, and the narrow agent-registry probe used for direct pushes.
 *
 * @module dsh-magica-castboard/host/exec/engine-helpers
 */
import { randomUUID } from 'node:crypto'

import { eventLog } from '../shared/event-log.ts'
import { isImSource, type TaskRecord } from '../model.ts'
import type { ContextForm } from './engine-contract.ts'

export interface SteerableAgent {
  status?: string
  steer?: (message: unknown) => void
  inject?: (message: unknown) => void
  followup?: (message: unknown) => void
}

interface AgentRegistryFace {
  get?: (id: string) => SteerableAgent | undefined
}

/** In progress and awaiting review both keep their session. */
export function keepsSession(status: string): boolean {
  return status === 'in_progress' || status === 'in_review'
}

/**
 * Whether a finished turn may release the session of this card.
 *
 * An IM card is a long-lived main channel: its session is the assistant itself, so it is
 * never released by status — only by the card being deleted. Releasing it would drop the
 * interaction answerers and questions from that assistant would stop reaching the IM.
 */
export function releasesSession(task: Pick<TaskRecord, 'status' | 'source' | 'trashedAt'> | undefined): boolean {
  if (task === undefined || task.trashedAt !== undefined) return true
  if (isImSource(task.source)) return false
  return !keepsSession(task.status)
}

/** Most recent execution record that actually has a session; scans full records, not summaries. */
export function latestSessionId(task: { executions: readonly { sessionId?: string }[] }): string | undefined {
  for (let index = task.executions.length - 1; index >= 0; index -= 1) {
    const sessionId = task.executions[index]?.sessionId
    if (sessionId !== undefined) return sessionId
  }
  return undefined
}

/**
 * Cold-session wake target. An imp assistant may have no castboard execution yet; in that
 * case the caller passes the exact session bound by the relation table.
 */
export function wakeSessionIdOf(
  task: { executions: readonly { sessionId?: string }[] },
  resumeSessionId?: string,
): string | undefined {
  return resumeSessionId ?? latestSessionId(task)
}

/** Never throws. */
export function writeEvent(level: 'info' | 'warn' | 'error', event: string, detail: string): void {
  eventLog(level, event, detail)
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function composeUserMessage(text: string): unknown {
  return {
    id: `msg-${randomUUID()}`,
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'user' },
  }
}

/**
 * The 0.2 format needs a producer-owned `source.kind` plus a form; the GUI reads
 * `snapshot.sections` and `notice.summary`. The V4 source omits the retired
 * `plugin` field entirely.
 */
export function buildContextMessage(
  section: string,
  text: string,
  form: ContextForm = 'snapshot',
  summary?: string,
): unknown {
  const kind = section === '' ? 'castboard-context' : section
  if (kind === 'plugin') {
    throw new Error("context section must not be 'plugin': dsh session format v4 rejects it")
  }
  let source: Record<string, unknown>
  if (form === 'notice') {
    if (summary === undefined || summary.trim() === '') {
      throw new Error(`context '${kind}' uses form 'notice' but has no summary`)
    }
    source = { kind, form, summary }
  } else if (form === 'instructions') {
    source = { kind, form }
  } else {
    source = { kind, form: 'snapshot', sections: [{ name: kind, text }] }
  }
  return {
    id: `msg-${randomUUID()}`,
    role: 'user',
    content: [{ type: 'text', text }],
    source,
  }
}

/**
 * Handles expose only followup / cancel / dispose; `steer`, `inject`, and live `status`
 * live on the Agent, so direct pushes reach it through `ctx.get('agents')`.
 */
export function resolveSteerableAgent(ctx: unknown, sessionId: string): SteerableAgent | undefined {
  if (ctx === null || ctx === undefined) return undefined
  const face = ctx as { get?: (name: string) => unknown }
  if (typeof face.get !== 'function') return undefined
  let registry: AgentRegistryFace | null | undefined
  try {
    registry = face.get('agents') as AgentRegistryFace | null | undefined
  } catch {
    return undefined
  }
  if (registry === null || registry === undefined || typeof registry.get !== 'function') return undefined
  try {
    return registry.get(sessionId) ?? undefined
  } catch {
    return undefined
  }
}
