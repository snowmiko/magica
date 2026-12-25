/**
 * Table-driven HTTP router for a prefix-mounted set of routes.
 *
 * The runtime keeps the original gate ordering: optional Connection authentication, method gate,
 * standalone Host/Origin fence, body gate, route match, handler, then the error fallback.
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import { HttpRouteError } from '@meiyukichan/dsh-magica-spellbook-contract'
import { readJsonBody } from './body.ts'
import { queryOf } from './query.ts'
import { sendJson, sendMethodNotAllowed, sendResponse } from './response.ts'
import { isTrustedHost, isTrustedInbound } from './trust.ts'
import type {
  JsonRouterConnection,
  JsonRouterMethod,
  JsonRouterOptions,
  JsonRouterRoute,
  JsonRouterTrust,
} from './types.ts'

const METHOD_PRIORITY: readonly JsonRouterMethod[] = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
const METHODS_WITH_BODY: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH'])
const PARAM_MARKER = ':'
const DEFAULT_BODY_LIMIT = 8192

async function readJsonMutation(
  request: IncomingMessage,
  bodyLimit: number,
  requireJsonContentType: boolean,
): Promise<Record<string, unknown>> {
  if (requireJsonContentType) {
    const contentType = request.headers['content-type']
    if (typeof contentType !== 'string' || !contentType.toLowerCase().startsWith('application/json')) {
      throw new HttpRouteError(415, 'invalid_input', 'content-type must be application/json')
    }
  }
  const declared = request.headers['content-length']
  if (typeof declared === 'string') {
    const size = Number(declared)
    if (Number.isFinite(size) && size > bodyLimit) {
      throw new HttpRouteError(413, 'invalid_input', `request body exceeds ${bodyLimit} bytes`)
    }
  }
  let parsed: unknown
  try {
    parsed = await readJsonBody(request, bodyLimit)
  } catch {
    throw new HttpRouteError(400, 'invalid_input', 'body is not valid JSON or too large')
  }
  if (parsed === undefined) return {}
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new HttpRouteError(400, 'invalid_input', 'body is not a JSON object')
  }
  return parsed as Record<string, unknown>
}

function splitSegments(path: string): readonly string[] {
  return path.split('/').filter((segment) => segment !== '')
}

/** Drop the query and fragment so matching sees only the pathname (a GET with `?id=` must still match). */
function pathnameOnly(url: string): string {
  const hash = url.indexOf('#')
  const withoutHash = hash < 0 ? url : url.slice(0, hash)
  const query = withoutHash.indexOf('?')
  return query < 0 ? withoutHash : withoutHash.slice(0, query)
}

function segmentsBelowPrefix(pathname: string, prefix: string): readonly string[] | undefined {
  const normalized = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix
  if (normalized === '') return splitSegments(pathname)
  if (pathname === normalized) return []
  if (!pathname.startsWith(`${normalized}/`)) return undefined
  return splitSegments(pathname.slice(normalized.length))
}

function decodeSegment(raw: string): string | null {
  try {
    return decodeURIComponent(raw)
  } catch {
    return null
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** A route pattern compiled into method + path segments, able to produce its own parameter map. */
class RoutePattern {
  readonly method: string
  readonly segments: readonly string[]
  readonly route: JsonRouterRoute

  constructor(route: JsonRouterRoute) {
    this.route = route
    this.method = route.method.toUpperCase()
    this.segments = splitSegments(route.path)
  }

  match(segments: readonly string[]): Record<string, string> | undefined {
    if (this.segments.length !== segments.length) return undefined
    const params: Record<string, string> = {}
    for (let index = 0; index < this.segments.length; index += 1) {
      const template = this.segments[index]
      const incoming = segments[index]
      if (template === undefined || incoming === undefined) return undefined
      if (template.startsWith(PARAM_MARKER)) {
        if (incoming === '') return undefined
        // An undecodable path parameter keeps its raw text; the handler decides how to treat it.
        const decoded = decodeSegment(incoming)
        params[template.slice(PARAM_MARKER.length)] = decoded ?? incoming
        continue
      }
      if (template !== incoming) return undefined
    }
    return params
  }
}

/** Compiled route table, including the Allow header ordering. */
class RouteTable {
  private readonly patterns: readonly RoutePattern[]

  constructor(routes: readonly JsonRouterRoute[]) {
    this.patterns = routes.map((route) => new RoutePattern(route))
  }

  hasMethod(method: string): boolean {
    return this.patterns.some((pattern) => pattern.method === method)
  }

  allowHeader(explicit: string | undefined): string {
    if (explicit !== undefined) return explicit
    return [...new Set(this.patterns.map((pattern) => pattern.method))]
      .sort(
        (a, b) =>
          METHOD_PRIORITY.indexOf(a as JsonRouterMethod) - METHOD_PRIORITY.indexOf(b as JsonRouterMethod),
      )
      .join(', ')
  }

  lookup(method: string, segments: readonly string[]): { route: JsonRouterRoute; params: Record<string, string> } | undefined {
    for (const pattern of this.patterns) {
      if (pattern.method !== method) continue
      const params = pattern.match(segments)
      if (params !== undefined) return { route: pattern.route, params }
    }
    return undefined
  }
}

function writeRouterFailure(response: ServerResponse, error: unknown): void {
  if (response.headersSent) return
  if (error instanceof HttpRouteError) {
    sendJson(response, error.status, { error: error.code, message: error.message })
    return
  }
  sendJson(response, 500, { error: 'internal', message: errorMessage(error) })
}

/** Runtime object that captures one router configuration and handles every request. */
class RouterRuntime {
  private readonly options: JsonRouterOptions
  private readonly table: RouteTable
  private readonly trust: JsonRouterTrust
  private readonly bodyLimit: number
  private readonly strictContentType: boolean
  private readonly onError: (response: ServerResponse, error: unknown) => void
  private readonly allowHeader: string

  constructor(options: JsonRouterOptions) {
    this.options = options
    this.table = new RouteTable(options.routes)
    this.trust = options.trust ?? 'strict'
    this.bodyLimit = options.maxBytes ?? DEFAULT_BODY_LIMIT
    this.strictContentType = options.requireJsonContentType ?? true
    this.onError = options.onError ?? writeRouterFailure
    this.allowHeader = this.table.allowHeader(options.allow)
  }

  async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      // 1. Host authentication, when the DSH Connection service is available.
      if (this.rejectByConnection(request, response)) return

      // 2. Method gate, checked against the table so nonexistent paths leak nothing.
      const method = (request.method ?? 'GET').toUpperCase()
      if (!this.table.hasMethod(method)) {
        if (this.options.onMethodNotAllowed !== undefined) this.options.onMethodNotAllowed(response, this.allowHeader)
        else sendMethodNotAllowed(response, this.allowHeader)
        return
      }

      // 3. Standalone fallback fence: loopback Host by default (DNS rebinding), then Origin / Sec-Fetch-Site.
      if (this.options.connection === undefined) this.enforceStandaloneTrust(request)

      // 4. Body gate for mutating methods.
      let body: Record<string, unknown> = {}
      if (METHODS_WITH_BODY.has(method)) {
        body = await readJsonMutation(request, this.bodyLimit, this.strictContentType)
      }

      // 5. Match the pathname only; query and hash are never part of the route.
      const remainder = segmentsBelowPrefix(pathnameOnly(request.url ?? ''), this.options.prefix)
      const matched = remainder === undefined ? undefined : this.table.lookup(method, remainder)
      if (matched === undefined) {
        if (this.options.onNotFound !== undefined) {
          this.options.onNotFound(response)
          return
        }
        sendResponse(response, 404, '')
        return
      }

      // 6. Handler.
      await matched.route.handler({
        request,
        response,
        params: matched.params,
        query: (key) => queryOf(request, key),
        body,
      })
    } catch (error) {
      // 7. Fallback.
      this.onError(response, error)
    }
  }

  private rejectByConnection(request: IncomingMessage, response: ServerResponse): boolean {
    const connection: JsonRouterConnection | undefined = this.options.connection
    if (connection === undefined) return false
    const rejection = connection.requestRejection(request)
    if (rejection === undefined) return false
    sendResponse(response, rejection, '')
    return true
  }

  private enforceStandaloneTrust(request: IncomingMessage): void {
    if (!isTrustedHost(request.headers.host, this.options.trustedHosts)) {
      throw new HttpRouteError(403, 'forbidden', 'untrusted host')
    }
    if (!isTrustedInbound(request, this.trust)) {
      throw new HttpRouteError(403, 'forbidden', 'cross-origin request rejected')
    }
  }
}

/**
 * Build a handler suitable for `webServer.register({ kind: 'prefix', path, handler })`.
 * @param options - Prefix, route table, trust policy, and hooks.
 */
export function createJsonRouter(
  options: JsonRouterOptions,
): (request: IncomingMessage, response: ServerResponse) => Promise<void> {
  const runtime = new RouterRuntime(options)
  return (request, response) => runtime.handle(request, response)
}
