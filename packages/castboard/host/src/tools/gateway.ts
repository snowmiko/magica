/**
 * Four capability gateways over the domain tool handlers.
 *
 * Domain definitions stay as the implementation layer. Gateways reuse their
 * execute/render functions, strip the gateway-only `capability` key, and adapt
 * the outputs that moved (comments out of task/issue reads).
 *
 * @module dsh-magica-castboard/host/tools/gateway
 */
import type { ToolDefinition as HostToolDefinition } from '@deepseek-ai/dsh-tools'

import type { ToolDefinition as HandlerDefinition } from './shared.ts'
import {
  applyArgAliases,
  argsOf,
  branchOf,
  capabilityOf,
  coerceArgs,
  commentRead,
  genericRender,
  handlerArgs,
  stripComments,
  type Args,
} from './gateway-codec.ts'
import {
  CASTBOARD_COMMENT_DESCRIPTION,
  CASTBOARD_COMMENT_SCHEMA,
  CASTBOARD_ISSUE_DESCRIPTION,
  CASTBOARD_ISSUE_SCHEMA,
  CASTBOARD_TASK_DESCRIPTION,
  CASTBOARD_TASK_SCHEMA,
  CASTBOARD_TEAMWORK_DESCRIPTION,
  CASTBOARD_TEAMWORK_SCHEMA,
} from './gateway-schema.ts'

interface GatewayCapability {
  readonly capability: string
  readonly handler: string
  readonly rename?: Readonly<Record<string, string>>
  readonly stripComments?: boolean
}

interface GatewaySpec {
  readonly name: string
  readonly description: string
  readonly parameters: Record<string, unknown>
  readonly capabilities: readonly GatewayCapability[]
}

const TASK_CAPABILITIES: readonly GatewayCapability[] = [
  { capability: 'list', handler: 'castboard_list' },
  { capability: 'get', handler: 'castboard_get', rename: { taskId: 'id' } },
  { capability: 'move', handler: 'castboard_move', rename: { taskId: 'id' } },
  { capability: 'report', handler: 'castboard_execution_report' },
  { capability: 'checklist', handler: 'castboard_checklist', rename: { taskId: 'id' } },
]

const ISSUE_CAPABILITIES: readonly GatewayCapability[] = [
  { capability: 'help', handler: 'castboard_issues_help' },
  { capability: 'create', handler: 'castboard_issues_create' },
  { capability: 'state', handler: 'castboard_issue_state', stripComments: true },
  { capability: 'links', handler: 'castboard_issue_links' },
  { capability: 'interactions', handler: 'castboard_interactions_list' },
  { capability: 'answer_interaction', handler: 'castboard_interaction_answer' },
  { capability: 'convert', handler: 'castboard_issue_task' },
]

const TEAMWORK_CAPABILITIES: readonly GatewayCapability[] = [
  { capability: 'groups', handler: 'castboard_issue_groups' },
  { capability: 'group_members', handler: 'castboard_issue_group_members' },
  { capability: 'devices', handler: 'castboard_issue_devices' },
  { capability: 'workspaces', handler: 'castboard_issue_workspaces' },
]

const COMMENT_CAPABILITIES: readonly GatewayCapability[] = [
  { capability: 'get', handler: 'castboard_issue_state' },
  { capability: 'add', handler: 'castboard_issue_comment_add' },
]

const GATEWAYS: readonly GatewaySpec[] = [
  {
    name: 'castboard_task',
    description: CASTBOARD_TASK_DESCRIPTION,
    parameters: CASTBOARD_TASK_SCHEMA,
    capabilities: TASK_CAPABILITIES,
  },
  {
    name: 'castboard_issue',
    description: CASTBOARD_ISSUE_DESCRIPTION,
    parameters: CASTBOARD_ISSUE_SCHEMA,
    capabilities: ISSUE_CAPABILITIES,
  },
  {
    name: 'castboard_teamwork',
    description: CASTBOARD_TEAMWORK_DESCRIPTION,
    parameters: CASTBOARD_TEAMWORK_SCHEMA,
    capabilities: TEAMWORK_CAPABILITIES,
  },
  {
    name: 'castboard_comment',
    description: CASTBOARD_COMMENT_DESCRIPTION,
    parameters: CASTBOARD_COMMENT_SCHEMA,
    capabilities: COMMENT_CAPABILITIES,
  },
]

/**
 * Build the four registered gateways from the domain tool definitions.
 *
 * @param handlers - Complete domain tool set; it is not exposed as-is.
 * @returns Four raw DSH tool definitions.
 */
export function buildGatewayTools(handlers: readonly HandlerDefinition[]): readonly HostToolDefinition[] {
  const byName = new Map(handlers.map(item => [item.name, item]))

  return GATEWAYS.map((gateway): HostToolDefinition => {
    const selected = new Map(gateway.capabilities.map(item => [item.capability, item]))

    return {
      name: gateway.name,
      description: gateway.description,
      parameters: gateway.parameters as never,
      output: {
        schema: {} as never,
        render: (rawArgs, value) => {
          const args = rawArgs as Args
          const capability = selected.get(capabilityOf(args))
          if (capability === undefined) return genericRender(value)
          if (gateway.name === 'castboard_comment' && capability.capability === 'get') return genericRender(value)
          const target = byName.get(capability.handler)
          if (target === undefined) return genericRender(value)
          const render = target.output.render as unknown as (args: unknown, value: unknown) => unknown
          return render(args, value) as never
        },
      },
      async execute(rawArgs, exec) {
        // The capability decides which schema branch applies, so read it first; it is a
        // plain string and needs no conversion.
        const raw = argsOf(rawArgs)
        const capabilityName = capabilityOf(raw)
        // A field the model named wrongly (`permission` for `decision`) is corrected
        // before conversion, so the converted value lands on the right field.
        const aliased = applyArgAliases(capabilityName, raw)
        // The schema admits the loose forms models actually emit (array-as-JSON-string,
        // "true", "20"); convert them to real values, starting from the branch this
        // capability selected. Anything unconvertible is left as received so the handler
        // reports the real error — the handler is a `defineTool` and validates the arguments
        // it is given, which is where the per-field rules live.
        const args = coerceArgs(branchOf(gateway.parameters, capabilityName), aliased) as Args
        const capability = selected.get(capabilityName)
        if (capability === undefined) throw new Error(`unsupported capability: ${capabilityName}`)
        if (gateway.name === 'castboard_comment' && capability.capability === 'get') {
          const target = byName.get(capability.handler)
          if (target === undefined) throw new Error('comment state handler is unavailable')
          const state = await target.execute({ issueId: args.issueId }, exec)
          return commentRead(state, args.limit) as never
        }
        const target = byName.get(capability.handler)
        if (target === undefined) throw new Error(`handler unavailable: ${capability.handler}`)
        const value = await target.execute(handlerArgs(args, capability.rename), exec)
        return (capability.stripComments === true ? stripComments(value) : value) as never
      },
    } as HostToolDefinition
  })
}
