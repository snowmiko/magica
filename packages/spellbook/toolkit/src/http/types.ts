/**
 * Type declarations shared by the HTTP helper modules.
 */

import type { IncomingMessage, ServerResponse } from 'node:http'

/** Per-route context (the handler does not receive the response object). */
export interface JsonRouteContext {
  request: IncomingMessage
  query(key: string): string | null
}

/** Return value of a single route: any value means 200; `{ status, body }` overrides the status. */
export type JsonRouteResult = unknown | { status: number; body?: unknown }

/** Single-route options (always strict same-origin). */
export interface JsonRouteOptions {
  method: string
  maxBytes?: number
  handler(body: unknown, context: JsonRouteContext): Promise<JsonRouteResult> | JsonRouteResult
}

/** Methods supported by the table-driven router. */
export type JsonRouterMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS'

/**
 * Structural view of the host's browser-authentication surface, so this SDK needs no dependency on
 * the host package.
 *
 * `ctx.connection.requestRejection(req)` is the standard host entry point for web routes: it checks
 * both Host / Origin and browser-session authentication, answering `401` or `403` to reject.
 */
export interface JsonRouterConnection {
  requestRejection(request: { readonly headers: IncomingMessage['headers'] }): 401 | 403 | undefined
}

/** Trust policy for standalone (connection-less) use. */
export type JsonRouterTrust = 'strict' | 'browser'

/** Handler context for the table-driven router; the handler writes the response itself. */
export interface JsonRouterContext {
  readonly request: IncomingMessage
  readonly response: ServerResponse
  readonly params: Readonly<Record<string, string>>
  query(key: string): string | null
  readonly body: Readonly<Record<string, unknown>>
}

/** One route row. */
export interface JsonRouterRoute {
  readonly method: JsonRouterMethod
  readonly path: string
  handler(context: JsonRouterContext): Promise<void> | void
}

/** Router options. */
export interface JsonRouterOptions {
  readonly prefix: string
  readonly routes: readonly JsonRouterRoute[]
  readonly trust?: JsonRouterTrust
  readonly maxBytes?: number
  readonly requireJsonContentType?: boolean
  readonly allow?: string
  readonly trustedHosts?: readonly string[]
  /**
   * Host Connection facade. When supplied, its `requestRejection` is authoritative for Host/Origin
   * checks and browser session authentication; otherwise the standalone `trust` and `trustedHosts`
   * checks apply instead.
   */
  readonly connection?: JsonRouterConnection
  onError?(response: ServerResponse, error: unknown): void
  onNotFound?(response: ServerResponse): void
  onMethodNotAllowed?(response: ServerResponse, allow: string): void
}
