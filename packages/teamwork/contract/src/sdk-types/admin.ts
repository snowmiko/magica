/**
 * Admin group (M3–M6): shutdown / account list / change global role / reset password.
 *
 * Two points:
 *  - `shutdown()` uses `local` auth: **loopback + `X-Shutdown-Token`** (from the lock file) or administrator two-header auth;
 *    the token travels only in a header (never in the query, which lands in access logs).
 *  - `resetPassword()` takes `newPassword` as plaintext and base64-encodes it here; on success all old tokens for that account become invalid.
 */
import type { CastboardTransport } from './transport.js';
import { type CastboardResult } from './result.js';
import { type CastboardAccount, type CastboardGlobalRole, type CastboardTeamworkPage } from './types.js';
export declare class CastboardAdminApi {
    private readonly transport;
    constructor(transport: CastboardTransport);
    /** M6 `GET /admin/accounts`: account list (paginated; never returns `accountToken`) */
    accounts(query?: {
        q?: string;
        pageNum?: number;
        pageSize?: number;
    }): Promise<CastboardResult<CastboardTeamworkPage<CastboardAccount>>>;
    /** M4 `PUT /admin/accounts/{accountId}/role`: change global role (the last administrator cannot be demoted) */
    setRole(accountId: string, role: CastboardGlobalRole): Promise<CastboardResult<CastboardAccount>>;
    /** M5 `POST /admin/accounts/{accountId}/password`: admin password reset (204; old token invalid immediately) */
    resetPassword(accountId: string, newPassword: string): Promise<CastboardResult<void>>;
    /**
     * M3 `POST /admin/shutdown`: shutdown (202, async).
     *
     * Two paths: `shutdownToken` (from the lock file, loopback only) or administrator two-header auth.
     */
    shutdown(options?: {
        shutdownToken?: string;
    }): Promise<CastboardResult<{
        ok: boolean;
        stopping: boolean;
    }>>;
}
