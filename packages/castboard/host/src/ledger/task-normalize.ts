/**
 * One-time task-detail migration from legacy `description` / `prompt` fields to `detail`.
 *
 * @module dsh-magica-castboard/host/ledger/task-normalize
 */
import type { TaskRecord } from '../model.ts'

export interface DetailMigration {
  filled: number
  cleaned: number
  skipped: number
  touched: TaskRecord[]
}

/**
 * Move body text from `description` / `prompt` into `detail`.
 *
 * Records may carry either field while only `detail` is current; without this the derive
 * layer would fall back to the title and the card would look as if it lost its body. The
 * migration is idempotent, since the redundant keys are removed once the value is copied.
 */
export function normalizeDetailFields(tasks: readonly TaskRecord[]): DetailMigration {
  const touched: TaskRecord[] = []
  let filled = 0
  let cleaned = 0
  let skipped = 0

  for (const task of tasks) {
    const record = task as unknown as Record<string, unknown>
    let changed = false

    if (typeof record.detail !== 'string' || record.detail.trim() === '') {
      const description = typeof record.description === 'string' ? record.description.trim() : ''
      const prompt = typeof record.prompt === 'string' ? record.prompt.trim() : ''
      const text = description !== '' ? description : prompt
      if (text !== '') {
        record.detail = text
        filled += 1
        changed = true
      } else if (record.detail === undefined) {
        record.detail = ''
        changed = true
      } else {
        skipped += 1
      }
    }

    if ('description' in record) {
      delete record.description
      cleaned += 1
      changed = true
    }
    if ('prompt' in record) {
      delete record.prompt
      cleaned += 1
      changed = true
    }
    if (changed) touched.push(task)
  }

  return { filled, cleaned, skipped, touched }
}
