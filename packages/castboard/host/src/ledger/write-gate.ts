/**
 * Serial write gate for a single JSON table: commit order follows call order, and a
 * rejected job does not poison the jobs queued after it.
 *
 * @module dsh-magica-castboard/host/ledger/write-gate
 */
export class WriteGate {
  private tail: Promise<unknown> = Promise.resolve()

  run<T>(job: () => Promise<T>): Promise<T> {
    const settled = this.tail.then(job, job)
    this.tail = settled.catch(() => undefined)
    return settled
  }
}
