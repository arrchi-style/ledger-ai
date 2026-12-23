/** What one hit sees: the hits in the current window, this one included, and when it ends. */
export interface RateLimitHit {
  readonly count: number;
  readonly resetAt: Date;
}

/**
 * Counts hits per key in fixed windows. Shared storage (Postgres) makes a limit hold across
 * every function instance; the in-memory one is for tests.
 */
export abstract class RateLimitStore {
  /** Adds a hit to the key's current window of `windowMs` and returns the new count. Atomic. */
  abstract hit(
    key: string,
    windowMs: number,
    now?: Date,
  ): Promise<RateLimitHit>;
  /** Deletes windows that started before `before`. Returns how many were deleted. */
  abstract purge(before: Date): Promise<number>;
}

/** The start of the fixed window `now` falls in: the same for every instance (clocks agree). */
export function windowStart(now: Date, windowMs: number): Date {
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

export class InMemoryRateLimitStore extends RateLimitStore {
  private readonly counts = new Map<string, { start: Date; count: number }>();

  async hit(
    key: string,
    windowMs: number,
    now = new Date(),
  ): Promise<RateLimitHit> {
    const start = windowStart(now, windowMs);
    const id = `${key}@${start.toISOString()}`;
    const count = (this.counts.get(id)?.count ?? 0) + 1;
    this.counts.set(id, { start, count });
    return { count, resetAt: new Date(start.getTime() + windowMs) };
  }

  async purge(before: Date): Promise<number> {
    let deleted = 0;
    for (const [id, { start }] of this.counts)
      if (start < before) {
        this.counts.delete(id);
        deleted++;
      }
    return deleted;
  }
}
