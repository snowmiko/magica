/**
 * Query-string parsing without relying on throw-fast URL helpers.
 */

import type { IncomingMessage } from 'node:http'

function decodeComponent(raw: string, plusIsSpace = false): string | null {
  try {
    // In a query string `+` stands for a space; in a path parameter it is a literal plus sign.
    return decodeURIComponent(plusIsSpace ? raw.replace(/\+/g, ' ') : raw)
  } catch {
    return null
  }
}

/**
 * Read one query parameter with hand-written parsing: malformed URLs never throw and undecodable
 * pairs are skipped rather than returned verbatim.
 *
 * Regression guard: `?a=%E0%A4&a=2` must yield `2`, not the raw undecodable first value.
 */
export function queryOf(request: IncomingMessage, key: string): string | null {
  const url = request.url ?? ''
  const delimiter = url.indexOf('?')
  if (delimiter < 0) return null
  for (const pair of url.slice(delimiter + 1).split('&')) {
    if (pair === '') continue
    const equals = pair.indexOf('=')
    const rawName = equals < 0 ? pair : pair.slice(0, equals)
    if (decodeComponent(rawName, true) !== key) continue
    if (equals < 0) return ''
    // Query values also treat `+` as a space (form encoding); path parameters keep the literal plus.
    const value = decodeComponent(pair.slice(equals + 1), true)
    if (value === null) continue
    return value
  }
  return null
}
