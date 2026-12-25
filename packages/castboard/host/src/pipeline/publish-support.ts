/**
 * Pure outcome math and small helpers for comment publishing.
 *
 * @module dsh-magica-castboard/host/pipeline/publish-support
 */
import type { PublishOutcome } from './publish.ts'

export function emptyOutcome(): PublishOutcome {
  return { attempted: 0, published: 0, failed: 0, skipped: 0 }
}

export function mergeOutcome(total: PublishOutcome, one: PublishOutcome): PublishOutcome {
  return {
    attempted: total.attempted + one.attempted,
    published: total.published + one.published,
    failed: total.failed + one.failed,
    skipped: total.skipped + one.skipped,
  }
}

export function unrefTimerHandle(handle: unknown): void {
  ;(handle as { unref?: () => void } | undefined)?.unref?.()
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** A cloud answer that proves the issue row does not exist (not a transient network failure). */
export function isMissingCloudAnchor(error: unknown): boolean {
  const text = errorMessage(error)
  return /\b(404|500)\b/.test(text)
    || /not[_ -]?found|not exist|不存在|unknown (?:issue|anchor)/i.test(text)
}
