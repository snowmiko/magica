/**
 * Transport base: **one request pipeline** (URL assembly / on-the-fly JWT signing / capability gate / concurrency gate / timeout / retry / error normalization).
 *
 * Nine decision points (design doc §11):
 *   ① capability check (missing from `/version.endpoints[]` → `unsupported`, zero requests)
 *   ② `pathOf`: substitute placeholders + `encodeURIComponent`; leftover `{` → `internal_error`
 *   ③ auth level: `public` / `signed` / `admin` / `local`
 *   ④ request body projection is done by the caller (group methods); this layer does not guess
 *   ⑤ `buildUrl`: query skips `undefined`/`null`/`''`
 *   ⑥ `auth.headers()`: sign HS256 on the fly (failure → `login_required`, zero requests)
 *   ⑦ fetch: `AbortSignal.timeout` is created by the outbound handle (`timeoutMs` is not a standard init field)
 *   ⑧ non-2xx normalization: `code` / `status` / `reason` / `body` (truncated to 2KB)
 *   ⑨ 401 four branches: re-sign once / fix skew and retry / code bug / `login_required`
 */
import { type CastboardAuthMode, type CastboardEndpointName, type CastboardHttpMethod } from './endpoints.js';
import { type CastboardFetch, type CastboardFetchOptions } from './net.js';
import { type CastboardResult } from './result.js';
import type { CastboardAuthLike } from './auth.js';
/** Default timeout (consistent with `CastboardOptions.timeoutMs`) */
export declare const CASTBOARD_DEFAULT_TIMEOUT_MS = 15000;
/** Outbound concurrency cap: a single Node process's libuv has only 4 thread-pool slots */
export declare const CASTBOARD_DEFAULT_MAX_CONCURRENCY = 4;
/** Default retry count (idempotent requests only) */
export declare const CASTBOARD_DEFAULT_RETRIES = 2;
/** Minimum timeout for file endpoints (large uploads/downloads) */
export declare const CASTBOARD_FILE_TIMEOUT_MS = 60000;
export interface CastboardTransportOptions {
    /** Normalized (prefix included) base URL */
    baseUrl: string;
    timeoutMs?: number;
    maxConcurrency?: number;
    retries?: number;
    /** Inject a custom fetch (still wrapped with the concurrency gate and timeout) */
    fetchImpl?: CastboardFetch;
    /** Outbound handle options (TLS / proxy); ignored when `fetchImpl` is given */
    fetchOptions?: CastboardFetchOptions;
    onRequest?: (info: {
        method: string;
        path: string;
        status: number;
        ms: number;
    }) => void;
    auth?: CastboardAuthLike;
    /** Known capability list (`/version.endpoints[]`); `null` = not probed */
    capabilities?: readonly string[] | null;
}
export interface CastboardRequestOptions {
    method?: CastboardHttpMethod;
    body?: unknown;
    query?: Record<string, string | number | boolean | null | undefined>;
    /** Used by `request()`; defaults to `signed` */
    auth?: CastboardAuthMode;
    timeoutMs?: number;
    /** Caller knows this request carries a business idempotency key → retry allowed (D15) */
    idempotent?: boolean;
    headers?: Record<string, string>;
}
export interface CastboardRawOptions {
    method?: CastboardHttpMethod;
    body?: string | Uint8Array;
    query?: Record<string, string | number | boolean | null | undefined>;
    auth?: CastboardAuthMode;
    timeoutMs?: number;
    idempotent?: boolean;
    headers?: Record<string, string>;
    /** No default timeout (large files / streaming) */
    noTimeout?: boolean;
}
export declare class CastboardTransport {
    readonly baseUrl: string;
    readonly timeoutMs: number;
    readonly maxConcurrency: number;
    readonly retries: number;
    private readonly auth;
    private readonly onRequest;
    private readonly fetchImpl;
    private readonly ownHandle;
    private capabilities;
    private disposed;
    constructor(options: CastboardTransportOptions);
    /** Update the capability list (`ops.probe()` result); `null` = disable the capability gate */
    setCapabilities(endpoints: readonly string[] | null): void;
    /** After probing, whether an endpoint is declared by the server */
    supports(name: CastboardEndpointName): boolean;
    /** Send a JSON request via the endpoint table */
    call<T>(name: CastboardEndpointName, params?: Record<string, string | number>, options?: Omit<CastboardRequestOptions, 'method' | 'auth'>): Promise<CastboardResult<T>>;
    /** Send a raw request via the endpoint table (caller reads `Response` itself) */
    callRaw(name: CastboardEndpointName, params?: Record<string, string | number>, options?: Omit<CastboardRawOptions, 'method' | 'auth'>): Promise<CastboardResult<Response>>;
    /** Escape hatch: send JSON to a bare path (outside the endpoint table, same host) */
    request<T>(path: string, options?: CastboardRequestOptions): Promise<CastboardResult<T>>;
    /** Escape hatch: send a raw request to a bare path */
    raw(path: string, options?: CastboardRawOptions): Promise<CastboardResult<Response>>;
    /** Dispose the outbound handle (idempotent, never throws) */
    dispose(): Promise<void>;
    private unsupported;
    /** Substitute placeholders + encode; leftover `{` → `internal_error` (never let a literal reach the server) */
    private pathOf;
    private buildUrl;
    private authHeaders;
    private loginRequired;
    private authFailure;
    private perform;
    private attempt;
    /** 401/403 branch: refresh headers and retry once. Returns `null` = let the upper layer normalize. */
    private handleAuthFailure;
    /** Direct fetch (no default timeout; uses `fetchDirect` under the TLS/proxy handle) */
    private fetchDirect;
    private parseJson;
}
