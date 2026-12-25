/**
 * Public surface of the outbound network helpers.
 *
 * The proxy-aware fetch session and the concurrency gate live under `./net/`; this file keeps the
 * historical module path and type exports stable for the provider and internal tests.
 *
 * @module @meiyukichan/dsh-magica-toolkit/net
 */

export { createProxyFetch } from './net/proxy.ts'
export { createLimitedFetch } from './net/limiter.ts'
export type {
  ProxyFetchHandle,
  ProxyFetchInit,
  ProxyFetchOptions,
} from './net/types.ts'
