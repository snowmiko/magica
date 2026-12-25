/**
 * Redaction rules applied before any diagnostic string is buffered, reported, or written.
 */

import { homedir } from 'node:os'

/** Locate the user home used for path redaction; never fall back to a relative path. */
export function resolveUserHome(): string {
  try {
    const home = homedir()
    if (typeof home === 'string' && home !== '') return home
  } catch {
    // Fall through to the descriptive failure below.
  }
  throw new Error(
    'unable to determine the user home directory (os.homedir() returned no value); export DSH_HOME to choose a location',
  )
}

/**
 * Scrub credentials, personal identifiers, and the user's home path from one string.
 * The rules are ordered so broader patterns cannot consume a boundary needed by a
 * narrower one (for example, the 18-digit ID rule before the mobile-number rule).
 */
export function sanitizeText(input: string): string {
  let output = input
  const home = (() => {
    try {
      return resolveUserHome()
    } catch {
      return undefined
    }
  })()
  if (home !== undefined && home.length > 0) output = output.split(home).join('~')
  output = output.replace(/[\u0000-\u001f\u007f]/g, '')
  output = output.replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-***')
  output = output.replace(/gh[pousr]_[A-Za-z0-9]{16,}/g, 'gh*_***')
  output = output.replace(/npm_[A-Za-z0-9]{16,}/g, 'npm_***')
  output = output.replace(/bearer\s+\S+/gi, 'Bearer ***')
  // A cookie value extends to the end of the line ("a=1; b=2"), so \S+ would only mask the first pair.
  output = output.replace(/(cookie|set-cookie)(\s*:\s*)[^\r\n]*/gi, '$1$2***')
  output = output.replace(/eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/g, 'jwt.***')
  output = output.replace(/(?<![\dXx])\d{17}[\dXx](?![\dXx])/g, '******************')
  output = output.replace(/(?<![\d])1[3-9]\d{9}(?![\d])/g, '1**********')
  output = output.replace(
    /(authorization|token|apikey|api-key|password|mtoken|x-auth-token)(\s*[=:]\s*)(?!Bearer \*\*\*)\S+/gi,
    '$1$2***',
  )
  return output
}
