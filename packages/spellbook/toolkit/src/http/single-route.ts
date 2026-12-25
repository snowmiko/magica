/**
 * One-route wrapper with method, same-origin, and JSON-body gates.
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import { readJsonBody } from './body.ts'
import { queryOf } from './query.ts'
import { sendJson, sendMethodNotAllowed } from './response.ts'
import { sameOrigin } from './trust.ts'
import type { JsonRouteOptions, JsonRouteResult } from './types.ts'

function isStatusResult(value: unknown): value is { status: number; body?: unknown } {
  return typeof value === 'object' && value !== null && typeof (value as { status?: unknown }).status === 'number'
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Wrap one route: method → same-origin → body → handler → error fallback. */
export function jsonRoute(
  options: JsonRouteOptions,
): (request: IncomingMessage, response: ServerResponse) => Promise<void> {
  const expectedVerb = options.method.toUpperCase()
  const expectBody = expectedVerb !== 'GET' && expectedVerb !== 'HEAD'
  return async (request, response) => {
    if ((request.method ?? '').toUpperCase() !== expectedVerb) {
      sendMethodNotAllowed(response, expectedVerb)
      return
    }
    if (!sameOrigin(request)) {
      sendJson(response, 403, { error: 'forbidden', message: 'same-origin request required' })
      return
    }
    let body: unknown
    if (expectBody) {
      try {
        body = await readJsonBody(request, options.maxBytes)
      } catch (error) {
        sendJson(response, 400, { error: 'bad request', message: describeError(error) })
        return
      }
    }
    try {
      const result = await options.handler(body, { request, query: (key) => queryOf(request, key) })
      handleRouteResult(response, result)
    } catch (error) {
      sendJson(response, 500, { error: 'internal', message: describeError(error) })
    }
  }
}

function handleRouteResult(response: ServerResponse, result: JsonRouteResult): void {
  if (isStatusResult(result)) {
    sendJson(response, result.status, result.body)
    return
  }
  sendJson(response, 200, result)
}
