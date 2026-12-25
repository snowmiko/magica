/**
 * Gateway argument decoding, schema-directed coercion, aliases, and comment filtering.
 *
 * @module dsh-magica-castboard/host/tools/gateway-codec
 */
import { decodeInteraction, isInteractionComment } from '../shared/interaction-protocol.ts'

export type Args = Record<string, unknown>

export function argsOf(raw: unknown): Args {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('arguments must be an object')
  }
  return raw as Args
}

export function capabilityOf(args: Args): string {
  const value = args.capability
  if (typeof value !== 'string' || value === '') throw new Error('capability is required')
  return value
}

/** Convert one scalar argument from its string form to its declared type. */
function coerceScalarValue(value: unknown, type: 'boolean' | 'integer'): unknown {
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (type === 'boolean') {
    // The schema admits the common spellings; match any casing so "True" also lands.
    const word = text.toLowerCase()
    if (word === 'true') return true
    if (word === 'false') return false
    return value
  }
  return /^\d+$/.test(text) ? Number(text) : value
}

/** Parse one string that should have been an array; anything else is returned unchanged. */
function decodeArrayValue(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : value
  } catch {
    return value
  }
}

/**
 * The schema node that carries a value's real shape.
 *
 * A field may be declared as alternatives (`oneOf: [array, string]`) because the loose
 * string form is what models sometimes emit. The string alternative is only a fallback, so
 * the structure lives in the other one; return that, or the node itself when there is no
 * alternative.
 *
 * @param node - One schema node.
 * @returns The node with `type` / `items` / `properties`, never the string fallback.
 */
function typedNodeOf(node: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(node.oneOf)) return node
  const option = (node.oneOf as unknown[]).find(candidate => candidate !== null && typeof candidate === 'object'
    && (candidate as { type?: unknown }).type !== 'string')
  return (option ?? {}) as Record<string, unknown>
}

/**
 * Normalise model-generated arguments against the schema that describes them.
 *
 * So that a small slip by the model does not fail the whole call, every gateway schema
 * declares arrays as "array or JSON string" and booleans / integers as "value or string".
 * This walk turns those string forms into the real values, driven by the schema itself
 * rather than a hand-kept list of field names, so a field added later is covered
 * automatically.
 *
 * Anything that cannot be converted is left exactly as it arrived, so the handler
 * reports the real problem instead of the gateway inventing a default.
 *
 * @param schema - The parameter schema for this position.
 * @param value - The argument value at this position.
 * @returns The normalised value.
 */
export function coerceArgs(schema: unknown, value: unknown): unknown {
  const node = (schema !== null && typeof schema === 'object' ? schema : {}) as Record<string, unknown>
  const typed = typedNodeOf(node)
  if (Array.isArray(value)) return value.map(item => coerceArgs(typed.items, item))
  if (value !== null && typeof value === 'object') {
    const properties = (typed.properties ?? {}) as Record<string, unknown>
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => [key, coerceArgs(properties[key], item)]))
  }
  if (typed.type === 'array') {
    const decoded = decodeArrayValue(value)
    // A parsed array is still unvisited: its elements may hold their own string forms.
    return decoded === value ? value : coerceArgs(typed, decoded)
  }
  if (typed.type === 'boolean' || typed.type === 'integer') return coerceScalarValue(value, typed.type)
  return value
}

/**
 * The schema branch that applies to one capability.
 *
 * A gateway schema is `oneOf` over its capabilities, and each branch holds the real
 * parameter definitions under `properties`. Conversion must start from that branch;
 * starting from the root would treat the list of branches as alternatives for one value.
 *
 * @param schema - The gateway parameter schema.
 * @param capability - The capability the call selected.
 * @returns The branch schema, or undefined when the capability is unknown.
 */
export function branchOf(schema: unknown, capability: string): unknown {
  const root = (schema !== null && typeof schema === 'object' ? schema : {}) as { oneOf?: unknown }
  if (!Array.isArray(root.oneOf)) return undefined
  return root.oneOf.find(branch => {
    const properties = (branch as { properties?: Record<string, unknown> } | null)?.properties
    const declared = (properties?.capability as { enum?: unknown } | undefined)?.enum
    return Array.isArray(declared) && declared.includes(capability)
  })
}

/**
 * Field names the model writes in place of the real one. A wrong name used to reach the
 * handler as a missing value, and for `decision` that made an approval look accepted
 * while the sandbox request stayed pending.
 */
const ARG_ALIASES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  answer_interaction: { permission: 'decision' },
}

/** Apply the aliases of one capability: `permission` on answer_interaction means `decision`. */
export function applyArgAliases(capability: string, args: Args): Args {
  const aliases = ARG_ALIASES[capability]
  if (aliases === undefined) return args
  const out = { ...args }
  for (const [wrong, right] of Object.entries(aliases)) {
    if (out[wrong] === undefined) continue
    // Both names given: one of them would be ignored silently, so refuse instead of guessing.
    if (out[right] !== undefined && out[right] !== out[wrong]) {
      throw new Error(`pass either ${right} or ${wrong}, not both with different values`)
    }
    out[right] = out[wrong]
    delete out[wrong]
  }
  return out
}

export function handlerArgs(args: Args, rename: Readonly<Record<string, string>> | undefined): Args {
  const { capability: _capability, ...rest } = args
  if (rename === undefined) return rest
  const out: Args = {}
  for (const [key, value] of Object.entries(rest)) out[rename[key] ?? key] = value
  return out
}

export function commentRead(value: unknown, limit: unknown): unknown {
  const record = value !== null && typeof value === 'object' ? value as Record<string, unknown> : {}
  const all = Array.isArray(record.comments) ? record.comments : []
  const max = typeof limit === 'number' && Number.isFinite(limit)
    ? Math.max(1, Math.min(200, Math.floor(limit)))
    : 50
  const visible = all.filter(row => {
    if (typeof row !== 'object' || row === null) return true
    const comment = row as { authorType?: string; body?: unknown }
    if (typeof comment.body !== 'string') return true
    if (!isInteractionComment({ authorType: comment.authorType, body: comment.body })) return true
    const decoded = decodeInteraction(comment.body)
    // Malformed control-like comments are text (parse-failure fallback); valid/unsupported
    // ones are represented by `castboard_issue interactions`, not raw JSON here.
    return !decoded.ok && decoded.reason === 'malformed'
  })
  return { comments: visible.slice(-max), attachments: record.attachments ?? [] }
}

export function stripComments(value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value
  // `commentsSource` describes where the rows came from (local vs shared library) — internal
  // plumbing the model has no use for, and noise in every receipt.
  const { comments: _comments, commentsSource: _source, ...rest } = value as Record<string, unknown>
  return rest
}

export function genericRender(value: unknown): Array<{ type: 'text'; text: string }> {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}
