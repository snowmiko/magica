/**
 * Teamwork auth provider: outbound request authentication headers only.
 *
 * The default implementation reads the existing teamwork credential file and
 * exchanges its long-term `accountToken` via the real server `/auth/token`
 * endpoint. Custom providers may replace this package by implementing just
 * `headers()`; login/register/password account flows live in teamwork-login.
 *
 * @module @meiyukichan/dsh-magica-teamwork-auth
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@meiyukichan/dsh-magica-spellbook-contract'
import {
  TeamworkAuthHeadersService,
  resolveTeamworkTls,
  teamworkBaseUrl,
  type CastboardAuthExchangeInput,
  type CastboardAuthGrant,
  type CastboardGlobalRole,
} from '@meiyukichan/dsh-magica-teamwork-contract'
import { CastboardAuth } from './auth.ts'

export const name = 'dsh-magica-teamwork-auth'
export default class TeamworkAuthProvider extends TeamworkAuthHeadersService {
  static inject = ['magicaToolkit']

  private readonly context: Context
  private readonly auth: CastboardAuth

  constructor(ctx: Context) {
    super(ctx)
    this.context = ctx
    const resolved = teamworkBaseUrl({ config: this.config })
    this.auth = new CastboardAuth({
      authExchange: input => this.exchange(input),
      ...(resolved.ok ? { serverKey: resolved.value } : {}),
    })
  }

  override headers(): Promise<Record<string, string> | null> {
    return this.auth.headers()
  }

  override refresh(): Promise<void> {
    return this.auth.refresh()
  }

  override onUnauthorized(): void {
    this.auth.onUnauthorized()
  }

  override globalRole(): CastboardGlobalRole | undefined {
    return this.auth.globalRole()
  }

  override get state() {
    return this.auth.state
  }

  override get accountId(): string | null {
    return this.auth.accountId
  }

  override get accountDisplayName(): string | null {
    return this.auth.accountDisplayName
  }

  override get accountToken(): string | null {
    return this.auth.accountToken
  }

  override acceptSession(session: Parameters<CastboardAuth['acceptSession']>[0]): void {
    this.auth.acceptSession(session)
  }

  override rotateAccountToken(accountToken: string, ttlSeconds?: number): void {
    this.auth.rotateAccountToken(accountToken, ttlSeconds)
  }

  override clearMemory(): void {
    this.auth.clearMemory()
  }

  override clearStored(alsoKey = false): void {
    this.auth.clearStored(alsoKey)
  }

  /** `/auth/token` is the only network operation performed by this plugin. */
  private async exchange(input: CastboardAuthExchangeInput): Promise<CastboardAuthGrant> {
    const resolved = teamworkBaseUrl({ config: this.config })
    if (!resolved.ok) throw new Error(resolved.reason)
    const tls = resolveTeamworkTls(this.config)
    const handle = this.context.magicaToolkit.createProxyFetch({
      defaultTimeoutMs: 15_000,
      insecure: !tls.rejectUnauthorized,
    })
    try {
      const response = await handle.fetch(`${resolved.value}/auth/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
        timeoutMs: 15_000,
      })
      const text = await response.text()
      let body: unknown = null
      try {
        body = text === '' ? null : JSON.parse(text)
      } catch {
        // Invalid JSON is reported as a refresh failure below.
      }
      if (!response.ok) {
        const record = body !== null && typeof body === 'object' && !Array.isArray(body)
          ? body as Record<string, unknown>
          : {}
        const error = new Error(
          typeof record['reason'] === 'string'
            ? record['reason']
            : `/auth/token failed with HTTP ${response.status}`,
        ) as Error & { status?: number; code?: string }
        error.status = response.status
        if (typeof record['code'] === 'string') error.code = record['code']
        throw error
      }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        throw new Error('/auth/token response is not an object')
      }
      return body as CastboardAuthGrant
    } finally {
      try {
        await handle.dispose()
      } catch {
        // best effort
      }
    }
  }
}

export { CredentialError, CredentialStore, defaultHome } from './credentials.ts'
export { CastboardAuth, CastboardAuthError } from './auth.ts'
export type {
  CastboardAuthDevice,
  CastboardAuthErrorCode,
  CastboardAuthExchange,
  CastboardAuthGrant,
  CastboardAuthLike,
  CastboardAuthOptions,
  CastboardAuthState,
  CastboardSession,
} from './auth.ts'
export type { StoredAuth, StoredCredential } from './credentials.ts'
