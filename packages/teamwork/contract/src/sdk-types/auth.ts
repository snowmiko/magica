/**
 * Session and auth: only store the long-term credential and the headers from the most recent `/auth/token` exchange.
 *
 * Iron rules:
 *  1. `accountToken` is the only long-term secret (in the local sample it = SHA256(account:password));
 *  2. Request headers are entirely determined by the server's `/auth/token`; the SDK does not sign JWTs or assume header names;
 *  3. When headers expire or the API returns 401, exchange again with `accountToken`, single-flight and retrying only once;
 *  4. `/auth/token` explicitly rejects account credentials → login_required; network/5xx → auth_refresh_failed.
 */
import { type CastboardGlobalRole } from './types.js';
export type CastboardAuthState = 'authenticated' | 'login_required' | 'anonymous';
/** Auth grant returned by the server's `/auth/token`. */
export interface CastboardAuthGrant {
    accountId: string;
    headers: Record<string, string>;
    expiresAt: number | null;
    displayName?: string | null;
    globalRole?: CastboardGlobalRole;
}
/** Optional device info in `/auth/token` requests; IP is not an identity. */
export interface CastboardAuthDevice {
    id?: string;
    host?: string;
    port?: number;
    os?: string;
}
export interface CastboardAuthExchangeInput {
    accountId: string;
    accountToken: string;
    device?: CastboardAuthDevice;
}
export type CastboardAuthExchange = (input: CastboardAuthExchangeInput) => Promise<CastboardAuthGrant>;
/** Session snapshot (long-term credential; `accountToken` never leaves the SDK). */
export interface CastboardSession {
    accountId: string;
    accountToken: string;
    ttlSeconds: number;
    displayName?: string | null;
    globalRole?: CastboardGlobalRole;
}
/** Minimal auth surface needed by the transport. */
export interface CastboardAuthLike {
    /** All auth headers to send with this request; `null` = no session. */
    headers(): Promise<Record<string, string> | null>;
    /** Force a re-exchange with `/auth/token`; concurrent calls share one Promise. */
    refresh(): Promise<void>;
    /** Known global role (local blocking for `admin` endpoints; `undefined` when unknown) */
    globalRole(): CastboardGlobalRole | undefined;
    /** Server says the current headers are invalid: clear only the headers, keep the long-term credential. */
    onUnauthorized(): void;
}
export type CastboardAuthErrorCode = 'login_required' | 'auth_exchange_missing' | 'auth_refresh_failed';
export declare class CastboardAuthError extends Error {
    readonly code: CastboardAuthErrorCode;
    readonly status: number;
    constructor(code: CastboardAuthErrorCode, message: string, status?: number);
}
export interface CastboardAuthOptions {
    /** Credential directory; defaults to `~/.dsh/storages/teamwork` */
    home?: string;
    /** Inject the session directly (CI / tests); takes precedence over `tokenProvider` */
    credentials?: CastboardSession;
    /** Asynchronously resolve a session (tests / custom credential source); called once only when there is no persisted session */
    tokenProvider?: () => Promise<CastboardSession | null>;
    /** `/auth/token` exchange; implemented by the client using a transport public request. */
    authExchange?: CastboardAuthExchange;
    /** Optional device info (function form to get the latest value on each refresh). */
    device?: CastboardAuthDevice | (() => CastboardAuthDevice | undefined);
    /** Notify the caller to clear its own cache on 401 / rejected credentials */
    onTokenInvalid?: () => void;
    /** Reused server identity (`baseUrl`); when it differs from the persisted value, **do not reuse** the credential */
    serverKey?: string;
}
export declare class CastboardAuth implements CastboardAuthLike {
    private readonly store;
    private readonly tokenProvider;
    private readonly authExchange;
    private readonly device;
    private readonly onTokenInvalid;
    private readonly serverKey;
    private session;
    private auth;
    private refreshPromise;
    private loginRequired;
    /** Session generation: during login/logout/token rotation, stale refresh results must not overwrite the new session. */
    private generation;
    private providerTried;
    /** Disable automatic restore after 401 / logout, to avoid restoring just-invalidated credentials. */
    private restoreDisabled;
    constructor(options?: CastboardAuthOptions);
    get state(): CastboardAuthState;
    get accountId(): string | null;
    get accountDisplayName(): string | null;
    /** Known global role (local blocking for `admin` endpoints) */
    globalRole(): CastboardGlobalRole | undefined;
    /** For troubleshooting only: treat `accountToken` as password-level secret; never log it */
    get accountToken(): string | null;
    /** Accept the long-term credential issued by the server after login/registration; headers are obtained by the subsequent `refresh()`. */
    acceptSession(session: CastboardSession): void;
    /** After a password change, rotate the long-term credential; old auth headers are invalid immediately and refreshed on the next request. */
    rotateAccountToken(accountToken: string, ttlSeconds?: number): void;
    /** Clear the in-memory session (keep the credential file; use `clearStored` on logout) */
    clearMemory(): void;
    /** Clear the credential file + memory (`alsoKey` deletes the key too) */
    clearStored(alsoKey?: boolean): void;
    headers(): Promise<Record<string, string> | null>;
    refresh(): Promise<void>;
    onUnauthorized(): void;
    /**
     * When there is no persisted session, allow an external `tokenProvider` to provide one.
     * A failure must not be mistaken for "not logged in", or callers would think they only need to log in again.
     */
    private needsProvider;
    private ensureSession;
    private doRefresh;
    private applyGrant;
    private authValid;
    private deviceOf;
    private notifyInvalid;
    private persistBestEffort;
    /**
     * The credential file may appear after the SDK is constructed (login writes it, another host instance writes it).
     * When the session is empty, read it again on demand; after 401/logout, `restoreDisabled` blocks re-reading.
     */
    private ensureRestored;
    private restore;
    private readSavedAccountId;
    private readSavedDisplayName;
    private persist;
}
