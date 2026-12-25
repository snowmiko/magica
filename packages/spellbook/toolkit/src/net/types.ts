/**
 * Public network-helper types kept on the original module path.
 */

import type { Agent as HttpAgent } from 'node:https'
import type { Agent as UndiciAgent } from 'undici'

/** Request options (a subset of undici `fetch`; no redirect, dispatcher, or duplex). */
export interface ProxyFetchInit {
  method?: string
  headers?: Record<string, string>
  body?: string | Buffer
  signal?: AbortSignal
  timeoutMs?: number
}

/** Construction options. */
export interface ProxyFetchOptions {
  /** Default request timeout; 30 000 ms when omitted. */
  defaultTimeoutMs?: number
  /**
   * Relax TLS verification for self-signed certificates on private networks. Defaults to `true` so
   * such networks work without extra setup; pass `false` to verify certificates strictly.
   *
   * The relaxation is carried by an agent scoped to this handle and never touches the process-wide
   * `NODE_TLS_REJECT_UNAUTHORIZED`.
   */
  insecure?: boolean
}

/** Outbound handle. */
export interface ProxyFetchHandle {
  fetch(url: string, init?: ProxyFetchInit): Promise<Response>
  configuredProxy(): string | null
  insecureFetch(url: string, init?: ProxyFetchInit): Promise<Response>
  readonly insecureAgent: UndiciAgent
  readonly insecureHttpsAgent: HttpAgent
  dispose(): Promise<void>
}
