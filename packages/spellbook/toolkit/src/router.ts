/**
 * Public surface of the inbound HTTP toolkit.
 *
 * Concrete behavior lives under `./http/` (response writing, body/query parsing, origin checks,
 * single-route wrapper, and the table-driven router runtime). This module keeps the historical
 * import path stable for the provider and for internal tests.
 *
 * @module @meiyukichan/dsh-magica-toolkit/router
 */

export { sendResponse, sendJson, sendText, sendMethodNotAllowed } from './http/response.ts'
export { readJsonBody } from './http/body.ts'
export { queryOf } from './http/query.ts'
export { sameOrigin, isTrustedInbound, isLoopbackHost, isTrustedHost } from './http/trust.ts'
export { jsonRoute } from './http/single-route.ts'
export { createJsonRouter } from './http/table-router.ts'
export type {
  JsonRouteContext,
  JsonRouteResult,
  JsonRouteOptions,
  JsonRouterMethod,
  JsonRouterConnection,
  JsonRouterTrust,
  JsonRouterContext,
  JsonRouterRoute,
  JsonRouterOptions,
} from './http/types.ts'
