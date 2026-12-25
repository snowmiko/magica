/**
 * Toolkit Service Definition: paths, HTTP, outbound fetch, and workspace helpers.
 *
 * @module @meiyukichan/dsh-magica-spellbook-contract/toolkit
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import type { Workspace, WorkspaceRegistry } from '@deepseek-ai/dsh-workspace'
import type { Agent as HttpAgent } from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Agent as UndiciAgent } from 'undici'

/** Error shape thrown by toolkit HTTP helpers. */
export class HttpRouteError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'HttpRouteError'
    this.status = status
    this.code = code
  }
}

// ── Toolkit: path helpers ──────────────────────────────────────

export type ToolkitUserHome = () => string
export type ToolkitResolveDshHome = (env?: Record<string, string | undefined>) => string
export type ToolkitDshHomePath = (...segments: string[]) => string

// ── Toolkit: HTTP helpers ──────────────────────────────────────

export interface JsonRouteContext {
  request: IncomingMessage
  query(key: string): string | null
}

export type JsonRouteResult = unknown | { status: number; body?: unknown }

export interface JsonRouteOptions {
  method: string
  maxBytes?: number
  handler(body: unknown, context: JsonRouteContext): Promise<JsonRouteResult> | JsonRouteResult
}

export type JsonRouterMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS'

/** Structural authentication surface; `ctx.connection` is the real host service. */
export interface JsonRouterConnection {
  requestRejection(request: { readonly headers: IncomingMessage['headers'] }): 401 | 403 | undefined
}

export type JsonRouterTrust = 'strict' | 'browser'

export interface JsonRouterContext {
  readonly request: IncomingMessage
  readonly response: ServerResponse
  readonly params: Readonly<Record<string, string>>
  query(key: string): string | null
  readonly body: Readonly<Record<string, unknown>>
}

export interface JsonRouterRoute {
  readonly method: JsonRouterMethod
  readonly path: string
  handler(context: JsonRouterContext): Promise<void> | void
}

export interface JsonRouterOptions {
  readonly prefix: string
  readonly routes: readonly JsonRouterRoute[]
  readonly trust?: JsonRouterTrust
  readonly maxBytes?: number
  readonly requireJsonContentType?: boolean
  readonly allow?: string
  readonly trustedHosts?: readonly string[]
  readonly connection?: JsonRouterConnection
  onError?(response: ServerResponse, error: unknown): void
  onNotFound?(response: ServerResponse): void
  onMethodNotAllowed?(response: ServerResponse, allow: string): void
}

export type ToolkitJsonHandler = (request: IncomingMessage, response: ServerResponse) => Promise<void>

export type ToolkitSendResponse = (
  response: ServerResponse,
  status: number,
  body: string | Buffer,
  headers?: Record<string, string>,
) => void

export type ToolkitSendJson = (response: ServerResponse, status: number, payload: unknown) => void

export type ToolkitSendText = (
  response: ServerResponse,
  status: number,
  text: string,
  contentType?: string,
) => void

export type ToolkitSendMethodNotAllowed = (response: ServerResponse, allow: string) => void

export type ToolkitSameOrigin = (request: IncomingMessage) => boolean

export type ToolkitReadJsonBody = (request: IncomingMessage, maxBytes?: number) => Promise<unknown>

export type ToolkitQueryOf = (request: IncomingMessage, key: string) => string | null

export type ToolkitJsonRoute = (options: JsonRouteOptions) => ToolkitJsonHandler

export type ToolkitCreateJsonRouter = (options: JsonRouterOptions) => ToolkitJsonHandler

export type ToolkitIsTrustedInbound = (request: IncomingMessage, trust?: JsonRouterTrust) => boolean

export type ToolkitIsLoopbackHost = (host: string) => boolean

export type ToolkitIsTrustedHost = (host: string | undefined, trustedHosts?: readonly string[]) => boolean

// ── Toolkit: outbound fetch helpers ────────────────────────────

export interface ToolkitProxyFetchInit {
  method?: string
  headers?: Record<string, string>
  body?: string | Buffer
  signal?: AbortSignal
  timeoutMs?: number
}

export interface ToolkitProxyFetchOptions {
  defaultTimeoutMs?: number
  insecure?: boolean
}

export interface ToolkitProxyFetchHandle {
  fetch(url: string, init?: ToolkitProxyFetchInit): Promise<Response>
  configuredProxy(): string | null
  insecureFetch(url: string, init?: ToolkitProxyFetchInit): Promise<Response>
  readonly insecureAgent: UndiciAgent
  readonly insecureHttpsAgent: HttpAgent
  dispose(): Promise<void>
}

export type ToolkitCreateProxyFetch = (options?: ToolkitProxyFetchOptions) => ToolkitProxyFetchHandle

export type ToolkitCreateLimitedFetch = <T>(
  fetcher: (url: string, init?: T) => Promise<Response>,
  concurrency: number,
) => (url: string, init?: T) => Promise<Response>

/** Source-compatible aliases retained for pre-split call sites. */
export type ProxyFetchInit = ToolkitProxyFetchInit
export type ProxyFetchOptions = ToolkitProxyFetchOptions
export type ProxyFetchHandle = ToolkitProxyFetchHandle

// ── Toolkit: workspace helpers ─────────────────────────────────

export interface ToolkitEnsureWorkspaceOptions {
  title?: string
  attachSessionId?: string
}

/** Source-compatible aliases retained for pre-split call sites. */
export type EnsureWorkspaceOptions = ToolkitEnsureWorkspaceOptions
export type DshWorkspaceLike = Workspace
export type DshWorkspaceRegistryLike = WorkspaceRegistry

export type ToolkitNormalizeProjectPath = (input: string) => string

export type ToolkitFindWorkspace = (projectPath: string) => Promise<DshWorkspaceLike | undefined>

export type ToolkitEnsureWorkspace = (
  projectPath: string,
  options?: ToolkitEnsureWorkspaceOptions,
) => Promise<DshWorkspaceLike | undefined>

export type ToolkitCreateWorkspace = (projectPath: string, title?: string) => Promise<DshWorkspaceLike>

// ── Toolkit service ────────────────────────────────────────────

/**
 * Shared utility service (`ctx.magicaToolkit`).
 *
 * The provider holds no state of its own. It exposes home-directory paths,
 * HTTP response and routing helpers, concurrency-bounded outbound fetch, and
 * workspace lookup over an optional `workspaceRegistry` service. Diagnostic
 * logging state belongs to `ctx.magicaEventLog` instead.
 */
export abstract class ToolkitService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'magicaToolkit')
  }

  abstract userHome(): string
  abstract resolveDshHome(env?: Record<string, string | undefined>): string
  abstract dshHomePath(...segments: string[]): string

  abstract sendResponse: ToolkitSendResponse
  abstract sendJson: ToolkitSendJson
  abstract sendText: ToolkitSendText
  abstract sendMethodNotAllowed: ToolkitSendMethodNotAllowed
  abstract sameOrigin: ToolkitSameOrigin
  abstract readJsonBody: ToolkitReadJsonBody
  abstract queryOf: ToolkitQueryOf
  abstract jsonRoute: ToolkitJsonRoute
  abstract createJsonRouter: ToolkitCreateJsonRouter
  abstract isTrustedInbound: ToolkitIsTrustedInbound
  abstract isLoopbackHost: ToolkitIsLoopbackHost
  abstract isTrustedHost: ToolkitIsTrustedHost

  abstract createProxyFetch: ToolkitCreateProxyFetch
  abstract createLimitedFetch: ToolkitCreateLimitedFetch

  abstract getWorkspaceRegistry(): DshWorkspaceRegistryLike | undefined
  abstract normalizeProjectPath: ToolkitNormalizeProjectPath
  abstract findWorkspace: ToolkitFindWorkspace
  abstract ensureWorkspace: ToolkitEnsureWorkspace
  abstract createWorkspace: ToolkitCreateWorkspace
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    magicaToolkit: ToolkitService
  }
}
