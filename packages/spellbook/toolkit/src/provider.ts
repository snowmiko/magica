/**
 * Cordis provider that registers the toolkit service (`ctx.magicaToolkit`).
 *
 * The provider is a thin composition layer: path helpers come from `./home.ts`, HTTP helpers from
 * `./router.ts`, outbound network helpers from `./net.ts`, and workspace operations from
 * `./workspace.ts`.
 */

import type { Context } from '@deepseek-ai/cordis'
import {
  ToolkitService,
  type DshWorkspaceRegistryLike,
  type ToolkitCreateLimitedFetch,
  type ToolkitCreateProxyFetch,
  type ToolkitCreateJsonRouter,
  type ToolkitCreateWorkspace,
  type ToolkitEnsureWorkspace,
  type ToolkitFindWorkspace,
  type ToolkitJsonRoute,
  type ToolkitNormalizeProjectPath,
  type ToolkitProxyFetchHandle,
  type ToolkitProxyFetchOptions,
  type ToolkitSameOrigin,
  type ToolkitSendJson,
  type ToolkitSendMethodNotAllowed,
  type ToolkitSendResponse,
  type ToolkitSendText,
  type ToolkitIsLoopbackHost,
  type ToolkitIsTrustedHost,
  type ToolkitIsTrustedInbound,
  type ToolkitReadJsonBody,
  type ToolkitQueryOf,
} from '@meiyukichan/dsh-magica-spellbook-contract'
import {
  dshHomePath as homePath,
  resolveDshHome as readDshHome,
  userHome as readUserHome,
} from './home.ts'
import {
  isLoopbackHost as checkLoopbackHost,
  isTrustedHost as checkTrustedHost,
  isTrustedInbound as checkTrustedInbound,
  jsonRoute as createJsonRoute,
  createJsonRouter as buildJsonRouter,
  queryOf as readQuery,
  readJsonBody as readRequestBody,
  sameOrigin as checkSameOrigin,
  sendJson as writeJson,
  sendMethodNotAllowed as writeMethodNotAllowed,
  sendResponse as writeResponse,
  sendText as writeText,
} from './router.ts'
import { createLimitedFetch as wrapLimitedFetch, createProxyFetch as buildProxyFetch } from './net.ts'
import {
  createWorkspace as createWorkspaceImpl,
  ensureWorkspace as ensureWorkspaceImpl,
  findWorkspace as findWorkspaceImpl,
  getWorkspaceRegistry as lookupWorkspaceRegistry,
  normalizeProjectPath as canonicalizePath,
} from './workspace.ts'

export default class ToolkitProvider extends ToolkitService {
  private readonly root: Context

  constructor(ctx: Context) {
    super(ctx)
    this.root = ctx
  }

  userHome(): string {
    return readUserHome()
  }

  resolveDshHome(env?: Record<string, string | undefined>): string {
    return readDshHome(env)
  }

  dshHomePath(...segments: string[]): string {
    return homePath(...segments)
  }

  sendResponse: ToolkitSendResponse = writeResponse
  sendJson: ToolkitSendJson = writeJson
  sendText: ToolkitSendText = writeText
  sendMethodNotAllowed: ToolkitSendMethodNotAllowed = writeMethodNotAllowed
  sameOrigin: ToolkitSameOrigin = checkSameOrigin
  readJsonBody: ToolkitReadJsonBody = readRequestBody
  queryOf: ToolkitQueryOf = readQuery
  jsonRoute: ToolkitJsonRoute = createJsonRoute
  createJsonRouter: ToolkitCreateJsonRouter = buildJsonRouter
  isTrustedInbound: ToolkitIsTrustedInbound = checkTrustedInbound
  isLoopbackHost: ToolkitIsLoopbackHost = checkLoopbackHost
  isTrustedHost: ToolkitIsTrustedHost = checkTrustedHost

  createProxyFetch: ToolkitCreateProxyFetch = (options?: ToolkitProxyFetchOptions) => buildProxyFetch(options)
  createLimitedFetch: ToolkitCreateLimitedFetch = (fetcher, concurrency) => wrapLimitedFetch(fetcher, concurrency)

  getWorkspaceRegistry(): DshWorkspaceRegistryLike | undefined {
    return lookupWorkspaceRegistry(this.root)
  }

  normalizeProjectPath: ToolkitNormalizeProjectPath = canonicalizePath
  findWorkspace: ToolkitFindWorkspace = (projectPath) => findWorkspaceImpl(this.root, projectPath)
  ensureWorkspace: ToolkitEnsureWorkspace = (projectPath, options) =>
    ensureWorkspaceImpl(this.root, projectPath, options)
  createWorkspace: ToolkitCreateWorkspace = (projectPath, title) =>
    createWorkspaceImpl(this.root, projectPath, title)
}

export type { ToolkitProxyFetchHandle, ToolkitProxyFetchOptions }
