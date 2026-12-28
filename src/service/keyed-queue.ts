/**
 * Runs tasks with the same key one at a time, in the order they arrive.
 * Only covers this process: with several instances, ordering needs a shared lock or CMS versioning.
 */
export function createKeyedQueue() {
  const lastByKey = new Map<string, Promise<void>>();

  return function enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = lastByKey.get(key) ?? Promise.resolve();
    const result = previous.then(task);
    // The next task waits for this one to finish, whether it succeeded or failed.
    const finished: Promise<void> = result.then(
      () => forget(key, finished),
      () => forget(key, finished),
    );
    lastByKey.set(key, finished);
    return result;
  };

  function forget(key: string, finished: Promise<void>): void {
    // Without this, the map would keep an entry for every card ever changed.
    if (lastByKey.get(key) === finished) lastByKey.delete(key);
  }
}
