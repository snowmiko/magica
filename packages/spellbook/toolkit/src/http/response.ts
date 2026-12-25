/**
 * The single response-writing surface for toolkit HTTP helpers.
 */

import type { ServerResponse } from 'node:http'

/** Write a response; if headers are already out, leave it untouched. */
export function sendResponse(
  response: ServerResponse,
  status: number,
  body: string | Buffer,
  headers: Record<string, string> = {},
): void {
  if (response.headersSent) return
  response.writeHead(status, headers)
  response.end(body)
}

/** Send JSON with `cache-control: no-store`. */
export function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  sendResponse(response, status, JSON.stringify(payload), {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
  })
}

/** Send text with `cache-control: no-store`. */
export function sendText(
  response: ServerResponse,
  status: number,
  text: string,
  contentType = 'text/plain; charset=utf-8',
): void {
  sendResponse(response, status, text, { 'cache-control': 'no-store', 'content-type': contentType })
}

/** Answer 405 and advertise the allowed methods. */
export function sendMethodNotAllowed(response: ServerResponse, allow: string): void {
  sendResponse(response, 405, '', { allow })
}
