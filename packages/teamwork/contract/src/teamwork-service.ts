/**
 * Teamwork Service Definitions.
 *
 * `teamwork` is the protocol service used by castboard/host consumers. Its
 * public surface mirrors the legacy `CastboardClient` except that login,
 * registration, password lifecycle and admin password reset are deliberately
 * absent; those belong to the optional teamwork-login package.
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import type { CastboardAdminApi } from './sdk-types/admin.ts'
import type { CastboardAuthApi } from './sdk-types/auth-api.ts'
import type { CastboardSession } from './sdk-types/auth.ts'
import type { CastboardClient } from './sdk-types/client.ts'
import type { CastboardAccount, CastboardGlobalRole } from './sdk-types/types.ts'
import type { TeamworkConfigOverrides } from './config.ts'

export const TEAMWORK_SERVICE = 'magicaTeamwork'
export const TEAMWORK_AUTH_HEADERS_SERVICE = 'magicaTeamworkAuthHeaders'
export const TEAMWORK_LOGIN_SERVICE = 'magicaTeamworkLogin'

/** Account-read-only face (login/register/password are intentionally excluded). */
export type TeamworkAuthReadApi = Pick<CastboardAuthApi, 'me' | 'lookupAccount'>

/** Account/admin face without password reset (password lifecycle lives in teamwork-login). */
export type TeamworkAdminApi = Pick<CastboardAdminApi, 'accounts' | 'setRole' | 'shutdown'>

/**
 * Remove class-private nominal members from the public service surface.
 *
 * Legacy API classes declare private transport fields; consumers only need
 * their public method sets, and local/remote providers are different class
 * declarations. Recursively projecting public keys keeps the service interface
 * structural without dropping any public method or field.
 */
type PublicShape<T> =
  T extends (...args: infer A) => infer R
    ? (...args: A) => R
    : T extends object
      ? { [K in keyof T]: PublicShape<T[K]> }
      : T

/** The non-login protocol surface provided by both teamwork-server and teamwork-sdk. */
export type TeamworkServiceFace = PublicShape<Pick<
  CastboardClient,
  | 'baseUrl'
  | 'timeoutMs'
  | 'maxConcurrency'
  | 'maxRetries'
  | 'userId'
  | 'instance'
  | 'os'
  | 'mineInstance'
  | 'project'
  | 'issue'
  | 'teamwork'
  | 'ultra'
  | 'device'
  | 'file'
  | 'ops'
  | 'request'
  | 'raw'
  | 'probe'
  | 'setCapabilities'
  | 'castboardMyProjects'
  | 'castboardProjectMembers'
  | 'castboardUserDevices'
  | 'castboardMyInstanceIssues'
  | 'issueCreate'
  | 'issueCreateMany'
  | 'issueUpdateStatus'
  | 'issueClaim'
  | 'issueAbandon'
  | 'issueRouting'
  | 'issueRunning'
  | 'issueFinalize'
  | 'issueRouted'
  | 'castboardIssueSources'
  | 'castboardAddIssueSource'
  | 'castboardDownloadIssueAttachments'
  | 'castboardIssueComments'
  | 'castboardAddIssueComments'
  | 'castboardCommentsSince'
  | 'castboardCommentCursor'
  | 'castboardWorkspaceIndexes'
  | 'castboardWorkspacePortal'
  | 'castboardUpsertWorkspaceIndex'
  | 'castboardUpsertWorkspacePortal'
  | 'castboardIssueStatuses'
  | 'dispose'
>> & {
  readonly auth: TeamworkAuthReadApi
  readonly admin: TeamworkAdminApi
  readonly state: TeamworkAuthState
  readonly accountId: string | null
  readonly accountToken: string | null
  readonly globalRole: CastboardGlobalRole | undefined
}

/**
 * Teamwork protocol service (`ctx.magicaTeamwork`).
 *
 * Local `teamwork-server` and remote `teamwork-sdk` are interchangeable
 * providers. Consumers must not import either provider implementation.
 */
export abstract class TeamworkService extends Service {
  constructor(ctx: Context) {
    super(ctx, TEAMWORK_SERVICE)
  }
}

// The protocol-facing members are merged into the Cordis service type. The
// concrete provider assigns the internal client's public members in its
// constructor; tests verify the complete surface.
export interface TeamworkService extends TeamworkServiceFace {}

export type TeamworkAuthState = 'authenticated' | 'login_required' | 'anonymous'

/**
 * Outbound authentication headers service (`ctx.magicaTeamworkAuthHeaders`).
 *
 * Only `headers()` is required. A custom auth plugin can implement just that
 * and omit account/login/password behaviour. The default teamwork-auth plugin
 * also exposes optional identity state and refresh hooks for the legacy flow.
 */
export interface TeamworkAuthHeadersFace {
  headers(): Promise<Record<string, string> | null>
  refresh?(): Promise<void>
  onUnauthorized?(): void
  globalRole?(): string | undefined
  readonly state?: TeamworkAuthState
  readonly accountId?: string | null
  /** Optional device instance (`ip:port`); SDK falls back to local IP:3080 when absent. */
  readonly mineInstance?: string | null
  /**
   * Optional SDK config overlay. Merged between SDK defaults and local config.json:
   * SDK defaults < auth config < local config.json. Never written back to disk.
   */
  readonly config?: TeamworkConfigOverrides
  readonly accountDisplayName?: string | null
  readonly accountToken?: string | null
  /** Called by teamwork-login after login/register to persist the new session. */
  acceptSession?(session: CastboardSession): void
  /** Called by teamwork-login after password change to rotate the long-term credential. */
  rotateAccountToken?(accountToken: string, ttlSeconds?: number): void
  /** Called by teamwork-login after logout to drop the in-memory session. */
  clearMemory?(): void
  /** Credential-file cleanup (used by logout). */
  clearStored?(alsoKey?: boolean): void
}

export abstract class TeamworkAuthHeadersService extends Service {
  constructor(ctx: Context) {
    super(ctx, TEAMWORK_AUTH_HEADERS_SERVICE)
  }

  abstract headers(): Promise<Record<string, string> | null>
}

export interface TeamworkAuthHeadersService extends TeamworkAuthHeadersFace {}

export interface TeamworkLoginStatus {
  state: TeamworkAuthState
  accountId: string | null
  displayName: string | null
  globalRole: CastboardGlobalRole | undefined
}

export interface TeamworkLoginSession {
  account: CastboardAccount
  accountToken: string
  ttlSeconds: number
}

export type TeamworkLoginResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; code: string; reason: string }

/**
 * Optional default host account implementation. Removing teamwork-login removes
 * this service and its client UI; the local server/remote protocol remain
 * available for deployments that install their own account provider/UI.
 */
export interface TeamworkLoginServiceFace {
  status(): TeamworkLoginStatus
  login(input: { accountId: string; password: string }): Promise<TeamworkLoginResult<TeamworkLoginSession>>
  register(input: { accountId: string; password: string; displayName?: string }): Promise<TeamworkLoginResult<TeamworkLoginSession>>
  changePassword(input: { oldPassword: string; newPassword: string }): Promise<TeamworkLoginResult<{ accountToken: string; ttlSeconds: number }>>
  logout(): Promise<TeamworkLoginResult<void>>
}

export abstract class TeamworkLoginService extends Service {
  constructor(ctx: Context) {
    super(ctx, TEAMWORK_LOGIN_SERVICE)
  }
}

export interface TeamworkLoginService extends TeamworkLoginServiceFace {}

declare module '@deepseek-ai/cordis' {
  interface Context {
    magicaTeamwork: TeamworkService
    magicaTeamworkAuthHeaders: TeamworkAuthHeadersService
    magicaTeamworkLogin: TeamworkLoginService
  }
}
