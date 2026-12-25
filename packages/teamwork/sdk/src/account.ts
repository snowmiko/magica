/**
 * Read-only account endpoints exposed by the SDK.
 *
 * Login/register/logout/password flows deliberately live in teamwork-login;
 * the SDK keeps account lookup/current-account reads for compatibility with
 * castboard and the account/admin protocol.
 */

import type { CastboardTransport } from './transport.ts'
import { castboardOk, type CastboardResult } from './result.ts'
import type { CastboardAccount } from './types.ts'
import { toAccount } from './wire.ts'

function isAccountLike(value: unknown): value is CastboardAccount {
  return value !== null && typeof value === 'object'
    && typeof (value as { accountId?: unknown }).accountId === 'string'
}

export class CastboardAccountApi {
  private readonly transport: CastboardTransport

  constructor(transport: CastboardTransport) {
    this.transport = transport
  }

  /** A3 `GET /auth/me`: current account (accepts both `{ account }` and bare account shapes). */
  async me(): Promise<CastboardResult<CastboardAccount>> {
    const result = await this.transport.call<CastboardAccount | { account?: CastboardAccount }>('authMe')
    if (!result.ok) return result
    const data = result.data
    const account = isAccountLike(data)
      ? data
      : isAccountLike((data as { account?: CastboardAccount }).account)
        ? (data as { account: CastboardAccount }).account
        : null
    if (account === null) {
      return {
        ok: false,
        status: result.status,
        code: 'internal_error',
        reason: 'authMe response does not contain an account',
      }
    }
    return castboardOk(result.status, account)
  }

  /** A6 `GET /auth/accounts?accountId=`: account lookup (administrator). */
  async lookupAccount(accountId: string): Promise<CastboardResult<{ exists: boolean; account: CastboardAccount | null }>> {
    const account = toAccount(accountId, 'accountId', '')
    if (!account.ok) return account.fail
    const result = await this.transport.call<{ exists?: boolean; account?: CastboardAccount | null }>('authAccountLookup', {}, {
      query: { accountId: account.value },
    })
    if (!result.ok) return result
    return castboardOk(result.status, {
      exists: result.data?.exists === true,
      account: result.data?.account ?? null,
    })
  }
}
