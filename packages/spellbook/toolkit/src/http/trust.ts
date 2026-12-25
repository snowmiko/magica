/**
 * Origin, Host, and connection checks used by both single-route and table-driven helpers.
 */

import type { IncomingMessage } from 'node:http'
import type { JsonRouterTrust } from './types.ts'

/** Strict same-origin test: a missing `Origin` is rejected; hosts are compared including the port. */
export function sameOrigin(request: IncomingMessage): boolean {
  const origin = request.headers.origin
  const host = request.headers.host
  if (typeof origin !== 'string' || typeof host !== 'string') return false
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

/** Whether an inbound request is trusted (`browser` permits requests that omit Origin). */
export function isTrustedInbound(request: IncomingMessage, trust: JsonRouterTrust = 'strict'): boolean {
  const site = request.headers['sec-fetch-site']
  if (typeof site === 'string' && site.toLowerCase() === 'cross-site') return false
  if (trust === 'browser' && request.headers.origin === undefined) return true
  return sameOrigin(request)
}

/**
 * Whether a Host header names a loopback address (optional port, optional IPv6 brackets).
 *
 * Checking Origin alone cannot defeat DNS rebinding: a hostname resolving to 127.0.0.1 gives the
 * browser a matching `Host` and `Origin` plus `Sec-Fetch-Site: same-origin`, so every legacy check
 * passes. Therefore Host must be loopback by default; deployments reachable through a domain opt in
 * via `trustedHosts`.
 */
export function isLoopbackHost(host: string): boolean {
  const bare = host.replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase()
  return bare === '127.0.0.1' || bare === 'localhost' || bare === '::1'
}

/** Whether a Host is acceptable: an explicit allowlist wins, otherwise it must be loopback. */
export function isTrustedHost(host: string | undefined, trustedHosts: readonly string[] = []): boolean {
  if (typeof host !== 'string' || host === '') return false
  const normalized = host.toLowerCase()
  if (trustedHosts.some((entry) => entry.toLowerCase() === normalized)) return true
  return isLoopbackHost(normalized)
}
