/**
 * Concurrency cap for outbound fetch functions.
 *
 * Unbounded concurrency can occupy all four libuv thread-pool slots and stall unrelated I/O.
 */

class ConcurrencyGate {
  private inFlight = 0
  private readonly waiters: Array<() => void> = []
  private readonly capacity: number

  constructor(capacity: number) {
    this.capacity = capacity
  }

  async enter(): Promise<void> {
    if (this.inFlight < this.capacity) {
      this.inFlight += 1
      return
    }
    await new Promise<void>((resolve) => this.waiters.push(resolve))
    this.inFlight += 1
  }

  leave(): void {
    this.inFlight = Math.max(0, this.inFlight - 1)
    const next = this.waiters.shift()
    if (next !== undefined) next()
  }
}

/**
 * Bound the concurrency of any fetch function.
 * @param fetcher - Original fetch function.
 * @param concurrency - Maximum simultaneous calls (floored, minimum 1).
 */
export function createLimitedFetch<T>(
  fetcher: (url: string, init?: T) => Promise<Response>,
  concurrency: number,
): (url: string, init?: T) => Promise<Response> {
  const gate = new ConcurrencyGate(Math.max(1, Math.floor(concurrency)))
  return async (url, init) => {
    await gate.enter()
    try {
      return await fetcher(url, init)
    } finally {
      gate.leave()
    }
  }
}
