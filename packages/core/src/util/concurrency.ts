import { GuardError } from "../net/errors.js";

export function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new GuardError("CANCELLED", "Operation cancelled");
}

/**
 * Map over items with at most `limit` concurrent tasks. Results keep input order.
 * Stops scheduling new work once `signal` is aborted.
 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
  signal?: AbortSignal,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      throwIfCancelled(signal);
      const i = next++;
      results[i] = await fn(items[i]!, i);
    }
  });
  await Promise.all(workers);
  return results;
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
