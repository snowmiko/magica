/**
 * Private-network outbound fetch with proxy awareness, scoped TLS policy, and timeouts.
 *
 * `ctx.web.fetch` is not used because the official provider only permits public unicast targets
 * (SSRF protection), which rejects self-signed certificates, private domains, and proxy-only
 * endpoints.
 */

import { Agent as HttpsAgent } from 'node:https'
import type { Agent } from 'undici'
import type { ProxyFetchHandle, ProxyFetchInit, ProxyFetchOptions } from './types.ts'
import { loadUndici, type UndiciNamespace } from './undici-module.ts'

const DEFAULT_TIMEOUT_MS = 30_000

function normalizeProxyUrl(value: string | undefined): string | null {
  if (value === undefined) return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  return trimmed.includes('://') ? trimmed : `http://${trimmed}`
}

function readProxyEnv(): { http: string | null; https: string | null } {
  const env = process.env
  const http = normalizeProxyUrl(env['http_proxy'] ?? env['HTTP_PROXY'] ?? env['npm_config_proxy'])
  const https = normalizeProxyUrl(env['https_proxy'] ?? env['HTTPS_PROXY'] ?? env['npm_config_https_proxy']) ?? http
  return { http, https }
}

/** One outbound session: owns its agents and proxy dispatcher until disposed. */
class ProxyFetchSession {
  readonly insecureAgent: Agent
  readonly insecureHttpsAgent: HttpsAgent
  private readonly undici: UndiciNamespace
  private readonly fallbackTimeout: number
  private sharedProxyAgent: Agent | undefined
  private closed = false

  constructor(options: ProxyFetchOptions) {
    // Private-network usability is the default: self-hosted SSO and internal model gateways commonly
    // serve self-signed certificates. Strict verification is opt-in with `insecure: false`. The
    // policy applies only to this session's own agents.
    const verifyCertificate = options.insecure === false
    this.fallbackTimeout = options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS
    this.undici = loadUndici()
    this.insecureAgent = new this.undici.Agent({ connect: { rejectUnauthorized: verifyCertificate } })
    this.insecureHttpsAgent = new HttpsAgent({ rejectUnauthorized: verifyCertificate })
  }

  configuredProxy(): string | null {
    // Diagnostics only ask whether a proxy exists; per-protocol selection happens in selectDispatcher.
    const env = readProxyEnv()
    return env.https ?? env.http
  }

  async fetch(url: string, init?: ProxyFetchInit): Promise<Response> {
    return this.send(url, init, true, false)
  }

  async insecureFetch(url: string, init?: ProxyFetchInit): Promise<Response> {
    // Streaming responses may outlive any overall timeout: no default timeout, always connect directly.
    return this.send(url, init, false, true)
  }

  async dispose(): Promise<void> {
    if (this.closed) return
    this.closed = true
    try {
      await this.insecureAgent.close()
      if (this.sharedProxyAgent !== undefined) await this.sharedProxyAgent.close()
    } catch {
      // Cleanup of the remaining agent still runs when one close fails.
    }
    try {
      this.insecureHttpsAgent.destroy()
    } catch {
      // Same as above.
    }
  }

  private selectDispatcher(): Agent {
    // An http-only proxy applies to http:// targets; https:// targets then connect directly.
    const env = readProxyEnv()
    if (env.http === null && env.https === null) return this.insecureAgent
    this.sharedProxyAgent ??= new this.undici.EnvHttpProxyAgent({
      ...(env.http === null ? {} : { httpProxy: env.http }),
      ...(env.https === null ? {} : { httpsProxy: env.https }),
    }) as unknown as Agent
    return this.sharedProxyAgent
  }

  private async send(
    url: string,
    init: ProxyFetchInit | undefined,
    applyTimeout: boolean,
    bypassProxy: boolean,
  ): Promise<Response> {
    if (this.closed) throw new Error('madoka-toolkit: outbound fetch handle was already disposed')
    // `insecureFetch` always connects directly: private-network deployments frequently have a proxy
    // that cannot reach their internal hosts, even when https_proxy is set.
    const dispatcher = bypassProxy ? this.insecureAgent : this.selectDispatcher()
    const signals: AbortSignal[] = []
    if (applyTimeout) signals.push(AbortSignal.timeout(init?.timeoutMs ?? this.fallbackTimeout))
    if (init?.signal !== undefined) signals.push(init.signal)
    const signal =
      signals.length === 0 ? undefined : signals.length === 1 ? signals[0] : AbortSignal.any(signals)
    const request: Record<string, unknown> = { dispatcher }
    if (init?.method !== undefined) request['method'] = init.method
    if (init?.headers !== undefined) request['headers'] = init.headers
    if (init?.body !== undefined) request['body'] = init.body
    if (signal !== undefined) request['signal'] = signal
    return this.undici.fetch(
      url,
      request as unknown as Parameters<UndiciNamespace['fetch']>[1],
    ) as unknown as Promise<Response>
  }
}

/**
 * Create a private-network outbound handle (synchronous).
 * @param options - Timeout and TLS policy.
 */
export function createProxyFetch(options: ProxyFetchOptions = {}): ProxyFetchHandle {
  // `insecureFetch` always connects directly (bypassing proxy environment), while `fetch` follows it.
  const session = new ProxyFetchSession(options)
  return {
    fetch: (url, init) => session.fetch(url, init),
    configuredProxy: () => session.configuredProxy(),
    insecureFetch: (url, init) => session.insecureFetch(url, init),
    insecureAgent: session.insecureAgent,
    insecureHttpsAgent: session.insecureHttpsAgent,
    dispose: () => session.dispose(),
  }
}
