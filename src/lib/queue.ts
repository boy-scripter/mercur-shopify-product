let tail: Promise<unknown> = Promise.resolve()

/**
 * Concurrency 1 per process: every sync workflow goes through this lock, so even if the
 * event bus delivers several jobs at once only one product is written at a time.
 * The lock is taken per product (not per batch), so a manual sync can slot in between
 * the products of a running batch.
 */
export function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = tail.then(task)
  tail = run.catch(() => undefined)
  return run
}

/** Lets the event loop breathe between products so HTTP requests stay responsive. */
export const yieldToEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve))
