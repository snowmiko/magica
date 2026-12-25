/**
 * Bounded in-memory log ring.
 */

import type { JournalEntry } from './model.ts'

/** Fixed-capacity journal that keeps the newest records and drops the oldest. */
export class RingJournal {
  private readonly records: JournalEntry[] = []
  private readonly capacity: number

  constructor(capacity: number) {
    this.capacity = capacity
  }

  add(entry: JournalEntry): void {
    this.records.push(entry)
    if (this.records.length > this.capacity) {
      this.records.splice(0, this.records.length - this.capacity)
    }
  }

  snapshot(): readonly JournalEntry[] {
    return this.records
  }

  get size(): number {
    return this.records.length
  }
}
