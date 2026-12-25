/**
 * Project-path normalization used only as a fallback; the registry remains canonical.
 */

import { normalize } from 'node:path'

/** Normalize a project path and strip trailing separators (except a drive root). */
export function normalizeProjectPath(input: string): string {
  if (input === '') return input
  let cleaned = normalize(input)
  while (cleaned.length > 1 && (cleaned.endsWith('\\') || cleaned.endsWith('/'))) {
    const shortened = cleaned.slice(0, -1)
    if (/^[A-Za-z]:$/.test(shortened)) break
    cleaned = shortened
  }
  return cleaned
}
