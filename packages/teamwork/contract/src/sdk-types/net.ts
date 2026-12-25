/**
 * Outbound fetch facade: **directly use the published `@meiyukichan/dsh-magica-spellbook`** `createProxyFetch` /
 * `createLimitedFetch` (no vendor, no link).
 *
 * ## Why another facade layer (instead of importing it everywhere)
 *
 * 1. **TLS semantics are inverted**: spellbook's `insecure` means "loosen" and defaults to `true`
 *    (certificates not verified by default); this SDK's `rejectUnauthorized` means "verify" and defaults to `true`
 *    (**strict by default**). Flipping it at the call site is easy to get wrong.
 * 2. **The most common path should not depend on undici**: spellbook's `createProxyFetch` requires `undici`
 *    at construction (it always builds an Agent). Meanwhile "strict TLS + no proxy" can use the runtime global
 *    `fetch`, and we should not make 90% of users install undici just to reach localhost. So the facade splits
 *    by mode:
 *      - `global`: strict TLS + no proxy → native `fetch` (zero dependencies)
 *      - `undici`: relaxed certificates or a proxy present → **spellbook's handle** (only then is undici needed)
 * 3. **Unified naming**: spellbook's `insecureFetch` (no timeout + always direct) is called `fetchDirect` here,
 *    used for F2 large-file downloads.
 *
 * Everything else (proxy tiers, `AbortSignal.any` merging, unconsumed bodies, concurrency-gate semantics) is
 * **entirely the published package's responsibility**.
 *
 * Docs: `docs/design/castboard-sdk-design.zh.md` §11.2
 */
/** Request options (a subset of undici `fetch`; no redirect / dispatcher / duplex) */
export interface CastboardFetchInit {
    method?: string;
    headers?: Record<string, string>;
    body?: string | Uint8Array;
    signal?: AbortSignal;
    /** Per-call timeout (ms); omitted uses the handle default. Ignored by `fetchDirect` */
    timeoutMs?: number;
}
export type CastboardFetch = (url: string, init?: CastboardFetchInit) => Promise<Response>;
export interface CastboardProxyConfig {
    http?: string;
    https?: string;
}
export interface CastboardFetchOptions {
    /** Default timeout; 15 000 ms by default */
    defaultTimeoutMs?: number;
    /**
     * Whether to verify certificates. **Defaults to `true` (strict)**; self-hosted services with
     * self-signed certificates on a private network need an explicit `false`.
     * Relaxation applies only to this handle (spellbook's Agent), never to the process-wide
     * `NODE_TLS_REJECT_UNAUTHORIZED`.
     */
    rejectUnauthorized?: boolean;
    /** Explicit proxy; `false` = force direct (ignore `http_proxy`/`https_proxy`); defaults to environment variables */
    proxy?: CastboardProxyConfig | false;
}
/** `global` = runtime global fetch (zero dependencies); `undici` = spellbook's Agent/proxy handle */
export type CastboardFetchMode = 'global' | 'undici';
export interface CastboardFetchHandle {
    fetch: CastboardFetch;
    /** No default timeout + **always direct** (large files / streaming responses) */
    fetchDirect: CastboardFetch;
    configuredProxy(): string | null;
    readonly mode: CastboardFetchMode;
    dispose(): Promise<void>;
}
/** Decide which path this config should take (pure computation; constructs no Agent) */
export declare function netModeOf(options?: CastboardFetchOptions): CastboardFetchMode;
/**
 * Create an outbound handle (synchronous, no I/O; `global` mode does not touch undici).
 *
 * Mode see `netModeOf()`: strict TLS and no proxy → `global`; otherwise → `undici` (spellbook implementation).
 */
export declare function createCastboardFetch(options?: CastboardFetchOptions): CastboardFetchHandle;
/**
 * Concurrency gate: **use the published package's implementation directly** (regardless of whether
 * a custom fetch is injected; the gate is applied at the fetch layer, so callers' `Promise.all` is bounded too).
 */
export declare function createLimitedFetch<TInit extends CastboardFetchInit | undefined>(fetcher: (url: string, init?: TInit) => Promise<Response>, concurrency: number): (url: string, init?: TInit) => Promise<Response>;
/** Bounded-concurrency map (order-preserving). Used by the composite layer for batch reads/uploads; spellbook has no such helper, so this layer implements it. */
export declare function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]>;
