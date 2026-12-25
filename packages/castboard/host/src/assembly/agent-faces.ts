/**
 * Runtime session and interaction faces built from the agent registry.
 *
 * @module dsh-magica-castboard/host/assembly/agent-faces
 */
import { createAgentInteractionFace } from '../exec/agent-interactions.ts'
import { createAgentSessions } from '../exec/agent-sessions.ts'
import type { SessionsFace } from '../exec/engine.ts'
import type { InteractionFace } from '../exec/interactions.ts'
import { listAgentsSafely } from './agent-registry.ts'
import { errorText, note } from './runtime-support.ts'

/**
 * Sessions come from the agent registry only. Keeping a second, legacy spellbook
 * session implementation next to it means two in-memory pending tables: an
 * approval registered in one is invisible to the other, and the board waits forever.
 */
export interface RuntimeSessionsOptions {
  ctx?: unknown
  resolveWorkspacePath?: (workspaceId: string) => string | undefined
}

export function createRuntimeSessions(options: RuntimeSessionsOptions): SessionsFace | undefined {
  if (options.ctx === undefined) return undefined
  try {
    return createAgentSessions({
      ctx: options.ctx,
      ...(options.resolveWorkspacePath === undefined
        ? {}
        : { resolveWorkspacePath: options.resolveWorkspacePath }),
    })
  } catch (error) {
    note('warn', 'agent-sessions-unavailable', errorText(error))
    return undefined
  }
}

/**
 * The board reads pending approvals/questions from the registered executors.
 * There is no second (legacy) source anymore, so a stale copy cannot hide an item.
 */
export function createRuntimeInteractionFace(host?: unknown): InteractionFace {
  if (host !== undefined) {
    try {
      const installed = listAgentsSafely(host)
      const detail = installed.length === 0
        ? 'agent (no executors)'
        : 'agent (' + installed.map(entry => entry.id).join(', ') + ')'
      note('info', 'interaction-face', detail)
      const base = createAgentInteractionFace(host)
      // Temporary probe: candidate approval/question counts and their sessions, to tell
      // "the executor returned nothing" apart from "filtered out by ownership".
      return {
        ...base,
        listPendingApprovals: async () => {
          const rows = await base.listPendingApprovals?.() ?? []
          note('info', 'interaction-list', `approvals=${String(rows.length)} sessions=${rows.map(row => row.sessionId).join(',')}`)
          return rows
        },
        listPendingQuestions: async () => {
          const rows = await base.listPendingQuestions?.() ?? []
          note('info', 'interaction-list', `questions=${String(rows.length)} sessions=${rows.map(row => row.sessionId).join(',')}`)
          return rows
        },
      }
    } catch (error) {
      note('warn', 'interaction-face-failed', errorText(error))
    }
  }
  const unavailable = (): never => {
    throw new Error('no agent executor is registered; approvals and questions cannot be answered')
  }
  return {
    listPendingApprovals: async () => [],
    listPendingQuestions: async () => [],
    answerApproval: async () => unavailable(),
    answerQuestion: async () => unavailable(),
    answerQuestionFull: async () => unavailable(),
    cancelQuestion: async () => unavailable(),
  }
}
