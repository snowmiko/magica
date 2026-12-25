/**
 * Admin group (M3–M6): shutdown / account list / change global role / reset password.
 *
 * Two points:
 *  - `shutdown()` uses `local` auth: **loopback + `X-Shutdown-Token`** (from the lock file) or administrator two-header auth;
 *    the token travels only in a header (never in the query, which lands in access logs).
 *  - `resetPassword()` takes `newPassword` as plaintext and base64-encodes it here; on success all old tokens for that account become invalid.
 */

import type { CastboardTransport } from './transport.ts'
import { castboardOk, type CastboardResult } from './result.ts'
import { isCastboardGlobalRole, type CastboardAccount, type CastboardGlobalRole, type CastboardTeamworkPage } from './types.ts'
import { toAccount } from './wire.ts'
import { normalizePage, pageParams } from './teamwork/shared.ts'
import { castboardFail } from './result.ts'

export class CastboardAdminApi {
  private readonly transport: CastboardTransport

  constructor(transport: CastboardTransport) {
    this.transport = transport
  }

  /** M6 `GET /admin/accounts`: account list (paginated; never returns `accountToken`) */
  async accounts(query: { q?: string; pageNum?: number; pageSize?: number } = {}): Promise<CastboardResult<CastboardTeamworkPage<CastboardAccount>>> {
    const { pageNum, pageSize } = pageParams(query)
    const result = await this.transport.call<unknown>('adminAccounts', {}, {
      query: { q: query.q, pageNum, pageSize },
    })
    if (!result.ok) return result
    return castboardOk(result.status, normalizePage<CastboardAccount>(result.data, { pageNum, pageSize }))
  }

  /** M4 `PUT /admin/accounts/{accountId}/role`: change global role (the last administrator cannot be demoted) */
  async setRole(accountId: string, role: CastboardGlobalRole): Promise<CastboardResult<CastboardAccount>> {
    const account = toAccount(accountId, 'accountId', '')
    if (!account.ok) return account.fail
    if (!isCastboardGlobalRole(role)) {
      return castboardFail({
        status: 400,
        code: 'invalid_role',
        reason: 'role 只能是 administrator / leader / user',
        field: 'role',
      })
    }
    return this.transport.call<CastboardAccount>('adminSetRole', { accountId: account.value }, { body: { role } })
  }

  /** M5 `POST /admin/accounts/{accountId}/password`: admin password reset (204; old token invalid immediately) */
  async resetPassword(accountId: string, newPassword: string): Promise<CastboardResult<void>> {
    const account = toAccount(accountId, 'accountId', '')
    if (!account.ok) return account.fail
    const encoded = Buffer.from(newPassword, 'utf8').toString('base64')
    return this.transport.call<void>('adminResetPassword', { accountId: account.value }, {
      body: { newPassword: encoded },
    })
  }

  /**
   * M3 `POST /admin/shutdown`: shutdown (202, async).
   *
   * Two paths: `shutdownToken` (from the lock file, loopback only) or administrator two-header auth.
   */
  async shutdown(options: { shutdownToken?: string } = {}): Promise<CastboardResult<{ ok: boolean; stopping: boolean }>> {
    const headers = options.shutdownToken === undefined ? undefined : { 'x-shutdown-token': options.shutdownToken }
    const result = await this.transport.call<{ ok?: boolean; stopping?: boolean }>('shutdown', {}, {
      ...(headers === undefined ? {} : { headers }),
    })
    if (!result.ok) return result
    return castboardOk(result.status, {
      ok: result.data?.ok === true,
      stopping: result.data?.stopping === true,
    })
  }
}
