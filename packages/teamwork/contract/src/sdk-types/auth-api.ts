/**
 * Account group (A1–A6): register / login / current account / logout / change password / look up account.
 *
 * Three conventions:
 *  - Password fields are **always base64(UTF-8)**: this layer accepts plaintext and encodes before sending; **never** write plaintext or base64 into logs or envelopes;
 *  - After login / registration **immediately** call `auth.acceptSession()` (memory + encrypted disk), and never leave a failed attempt "pretending to be logged in";
 *  - `logout()` clears the in-memory session and credential file (the server has no session table; at most it clears the auth cache).
 */
import type { CastboardAuth } from './auth.js';
import type { CastboardTransport } from './transport.js';
import { type CastboardResult } from './result.js';
import type { CastboardAccount, CastboardAuthSession, CastboardGlobalRole } from './types.js';
export interface CastboardRegisterInput {
    accountId: string;
    /** Plaintext; this layer handles base64 */
    password: string;
    displayName?: string;
}
export interface CastboardLoginInput {
    accountId: string;
    /** Plaintext; this layer handles base64 */
    password: string;
}
export declare class CastboardAuthApi {
    private readonly transport;
    private readonly auth;
    constructor(transport: CastboardTransport, auth: CastboardAuth);
    /** A1 `POST /auth/register`: registering logs you in (the first account automatically becomes administrator) */
    register(input: CastboardRegisterInput): Promise<CastboardResult<CastboardAuthSession>>;
    /** A2 `POST /auth/login`: login (the same account always gets the same `accountToken`) */
    login(input: CastboardLoginInput): Promise<CastboardResult<CastboardAuthSession>>;
    /**
     * A3 `GET /auth/me`: current account.
     *
     * The server returns `{ account }` (`api-design` §1.3 says bare `AccountVo`; **follow the code**);
     * this layer accepts both shapes.
     */
    me(): Promise<CastboardResult<CastboardAccount>>;
    /** A4 `POST /auth/logout`: clear the server auth cache + clear the local session (keep the key file) */
    logout(options?: {
        allDevices?: boolean;
    }): Promise<CastboardResult<void>>;
    /** A5 `PUT /auth/password`: change password (the response carries the **new secret**, applied locally directly; no re-login needed) */
    changePassword(input: {
        oldPassword: string;
        newPassword: string;
    }): Promise<CastboardResult<{
        accountToken: string;
        ttlSeconds: number;
    }>>;
    /** A6 `GET /auth/accounts?accountId=`: look up whether an account exists (administrator) */
    lookupAccount(accountId: string): Promise<CastboardResult<{
        exists: boolean;
        account: CastboardAccount | null;
    }>>;
    /** A6 supplement: only needed for role changes (M4); kept in the admin group */
    static isRole(value: unknown): value is CastboardGlobalRole;
    private accept;
}
