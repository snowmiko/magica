/**
 * Concurrency primitives. dsh web is a single Node process with a 4-slot libuv thread
 * pool, so an unbounded `Promise.all` over one-I/O-per-item work starves every HTTP
 * handler, including other plugins'. Batches go through `mapLimit` at 2..4 lanes instead.
 *
 * @module dsh-magica-castboard/host/shared/async
 */

/**
 * Fixed-width batches: every batch resolves before the next starts. Useful when a caller
 * wants bounded bursts (for example detail-file reads) rather than a rolling worker pool.
 */
export async function mapInBatches<T, R>(
  items: readonly T[],
  width: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = []
  for (let start = 0; start < items.length; start += width) {
    const slice = items.slice(start, start + width)
    results.push(...await Promise.all(slice.map(run)))
  }
  return results
}

/**
 * Fixed-concurrency batch that preserves input order.
 *
 * A rejection from any item rejects the whole call (handle per-item failures inside
 * `run`); the lane count is at least 1, and an empty input starts no lane.
 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const total = items.length
  const laneCount = Math.min(Math.max(1, Math.floor(limit)), total)
  const results: R[] = new Array<R>(total)
  let nextIndex = 0

  // Reserving an index is synchronous, so two lanes can never run the same item even
  // though each awaits its own work.
  const runLane = async (): Promise<void> => {
    while (nextIndex < total) {
      const index = nextIndex
      nextIndex += 1
      results[index] = await run(items[index]!, index)
    }
  }

  await Promise.all(Array.from({ length: laneCount }, () => runLane()))
  return results
}
