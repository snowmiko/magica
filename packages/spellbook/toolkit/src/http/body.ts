/**
 * JSON request-body reading with a size cap.
 */

import type { IncomingMessage } from 'node:http'

/** Read a JSON body; rejects with `request body too large` once the limit is crossed. */
export async function readJsonBody(request: IncomingMessage, maxBytes = 8192): Promise<unknown> {
  const parts: Buffer[] = []
  let total = 0
  for await (const chunk of request) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string)
    total += part.length
    if (total > maxBytes) throw new Error('request body too large')
    parts.push(part)
  }
  if (total === 0) return undefined
  return JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown
}
