/**
 * Outbound fetch facade.
 *
 * The SDK plugin consumes the toolkit network service through `CastboardNetwork`;
 * the SDK itself never imports the legacy spellbook runtime. Strict TLS with no
 * proxy can still use native fetch; relaxed TLS and proxied traffic go through
 * the toolkit's network handle.
 */

/** Request options (a subset of undici `fetch`; no redirect / dispatcher / duplex) */
export interface CastboardFetchInit {
  method?: string
  headers?: Record<string, string>
  body?: string | Uint8Array
  signal?: AbortSignal
  /** Per-call timeout (ms); omitted uses the handle default. Ignored by `fetchDirect` */
  timeoutMs?: number
}

export type CastboardFetch = (url: string, init?: CastboardFetchInit) => Promise<Response>

export interface CastboardProxyConfig {
  http?: string
  https?: string
}

export interface CastboardFetchOptions {
  /** Default timeout; 15 000 ms by default */
  defaultTimeoutMs?: number
  /** Verify certificates; defaults to true (strict). */
  rejectUnauthorized?: boolean
  /** Explicit proxy; `false` = force direct; defaults to environment variables */
  proxy?: CastboardProxyConfig | false
}

export interface CastboardNetworkHandle {
  fetch(url: string, init?: CastboardFetchInit): Promise<Response>
  insecureFetch(url: string, init?: CastboardFetchInit): Promise<Response>
  configuredProxy?(): string | null
  dispose(): Promise<void>
}

/** Toolkit-backed network capability injected by teamwork-sdk. */
export interface CastboardNetwork {
  createProxyFetch(options?: { defaultTimeoutMs?: number; insecure?: boolean }): CastboardNetworkHandle
  createLimitedFetch<TInit extends CastboardFetchInit | undefined>(
    fetcher: (url: string, init?: TInit) => Promise<Response>,
    concurrency: number,
  ): (url: string, init?: TInit) => Promise<Response>
}

/** `global` = runtime global fetch (zero dependencies); `undici` = toolkit's network handle */
export type CastboardFetchMode = 'global' | 'undici'

export interface CastboardFetchHandle {
  fetch: CastboardFetch
  /** No default timeout + always direct (large files / streaming responses) */
  fetchDirect: CastboardFetch
  configuredProxy(): string | null
  readonly mode: CastboardFetchMode
  dispose(): Promise<void>
}

function pickUrl(value: string | undefined): string | null {
  if (value === undefined) return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  return trimmed.includes('://') ? trimmed : `http://${trimmed}`
}

function proxyFromEnv(): { http: string | null; https: string | null } {
  const env = process.env
  const http = pickUrl(env['http_proxy'] ?? env['HTTP_PROXY'] ?? env['npm_config_proxy'])
  const https =
    pickUrl(env['https_proxy'] ?? env['HTTPS_PROXY'] ?? env['npm_config_https_proxy']) ?? http
  return { http, https }
}

function mergeSignals(signals: readonly (AbortSignal | undefined)[]): AbortSignal | undefined {
  const list = signals.filter((s): s is AbortSignal => s !== undefined)
  if (list.length === 0) return undefined
  if (list.length === 1) return list[0]
  return AbortSignal.any(list)
}

/** Decide which path this config should take (pure computation; constructs no Agent). */
export function netModeOf(options: CastboardFetchOptions = {}): CastboardFetchMode {
  const rejectUnauthorized = options.rejectUnauthorized ?? true
  const explicit = options.proxy
  const env = explicit === false ? { http: null, https: null } : proxyFromEnv()
  const http = explicit !== undefined && explicit !== false ? pickUrl(explicit.http) ?? env.http : env.http
  const https = explicit !== undefined && explicit !== false ? pickUrl(explicit.https) ?? env.https : env.https
  const hasProxy = http !== null || https !== null
  return rejectUnauthorized && !hasProxy ? 'global' : 'undici'
}

/** Direct implementation using global fetch (strict TLS + no proxy; zero dependencies). */
function globalHandle(options: CastboardFetchOptions): CastboardFetchHandle {
  const defaultTimeoutMs = options.defaultTimeoutMs ?? 15_000
  const run = async (url: string, init: CastboardFetchInit | undefined, useTimeout: boolean): Promise<Response> => {
    const request: RequestInit = {}
    if (init?.method !== undefined) request.method = init.method
    if (init?.headers !== undefined) request.headers = init.headers
    if (init?.body !== undefined) request.body = init.body as never
    const signal = mergeSignals([
      useTimeout ? AbortSignal.timeout(init?.timeoutMs ?? defaultTimeoutMs) : undefined,
      init?.signal,
    ])
    if (signal !== undefined) request.signal = signal
    return fetch(url, request)
  }
  return {
    mode: 'global',
    fetch: (url, init) => run(url, init, true),
    fetchDirect: (url, init) => run(url, init, false),
    configuredProxy: () => null,
    async dispose() {
      /* global fetch needs no disposal */
    },
  }
}

/** Use the toolkit network handle for relaxed TLS or proxied traffic. */
function networkHandle(options: CastboardFetchOptions, network: CastboardNetwork): CastboardFetchHandle {
  let handle: CastboardNetworkHandle | null = null
  let configuredProxy: string | null = null
  let disposed = false

  const ensure = (): CastboardNetworkHandle => {
    if (handle !== null) return handle
    handle = network.createProxyFetch({
      defaultTimeoutMs: options.defaultTimeoutMs ?? 15_000,
      insecure: !(options.rejectUnauthorized ?? true),
    })
    configuredProxy = handle.configuredProxy?.() ?? null
    return handle
  }

  return {
    mode: 'undici',
    fetch: (url, init) => {
      if (disposed) return Promise.reject(new Error('castboard-fetch: handle already disposed'))
      return ensure().fetch(url, init)
    },
    fetchDirect: (url, init) => {
      if (disposed) return Promise.reject(new Error('castboard-fetch: handle already disposed'))
      return ensure().insecureFetch(url, init)
    },
    configuredProxy: () => {
      if (configuredProxy === null && handle === null) ensure()
      return configuredProxy
    },
    async dispose() {
      if (disposed) return
      disposed = true
      if (handle !== null) {
        try {
          await handle.dispose()
        } catch {
          /* best-effort */
        }
        handle = null
      }
      configuredProxy = null
    },
  }
}

/** Create an outbound handle. The toolkit network is required only for undici mode. */
export function createCastboardFetch(
  options: CastboardFetchOptions = {},
  network?: CastboardNetwork,
): CastboardFetchHandle {
  if (netModeOf(options) === 'global') return globalHandle(options)
  if (network === undefined) {
    throw new Error('castboard-fetch: TLS relaxation/proxy requires the toolkit network service')
  }
  return networkHandle(options, network)
}

/** Local fallback concurrency gate (the plugin uses the toolkit implementation instead). */
export function createLimitedFetch<TInit extends CastboardFetchInit | undefined>(
  fetcher: (url: string, init?: TInit) => Promise<Response>,
  concurrency: number,
): (url: string, init?: TInit) => Promise<Response> {
  const width = Math.max(1, Math.floor(concurrency))
  let active = 0
  const queue: Array<() => void> = []
  const release = (): void => {
    active -= 1
    const next = queue.shift()
    next?.()
  }
  return (url, init) => new Promise<Response>((resolve, reject) => {
    const run = (): void => {
      active += 1
      Promise.resolve()
        .then(() => fetcher(url, init))
        .then(resolve, reject)
        .finally(release)
    }
    if (active < width) run()
    else queue.push(run)
  })
}

/** Bounded-concurrency map (order-preserving). */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const width = Math.max(1, Math.floor(limit))
  const results = new Array<R>(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(width, items.length) }, async () => {
    for (;;) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return
      results[index] = await fn(items[index]!, index)
    }
  })
  await Promise.all(workers)
  return results
}
