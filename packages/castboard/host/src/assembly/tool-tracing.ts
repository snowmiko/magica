/**
 * Optional trace wrapper around tool execution (`CASTBOARD_TRACE=1`).
 *
 * @module dsh-magica-castboard/host/assembly/tool-tracing
 */
import type { ToolDefinition as HostToolDefinition } from '@deepseek-ai/dsh-tools'

import { eventLog } from '../shared/event-log.ts'
import { tracePayload } from '../tools/task-tools.ts'
import { errorText } from './runtime-support.ts'

/** `CASTBOARD_TRACE=1` wraps tool execution in sanitized logging. */
export function traceTool(definition: HostToolDefinition, enabled: boolean): HostToolDefinition {
  if (!enabled) return definition
  const original = definition.execute
  return {
    ...definition,
    execute: async (args, exec) => {
      eventLog('info', 'trace-tool-call', `${definition.name} ${tracePayload(args)}`)
      try {
        const value = await original(args, exec)
        eventLog('info', 'trace-tool-result', `${definition.name} ${tracePayload(value)}`)
        return value
      } catch (error) {
        eventLog('info', 'trace-tool-error', `${definition.name} ${tracePayload(errorText(error))}`)
        throw error
      }
    },
  }
}
