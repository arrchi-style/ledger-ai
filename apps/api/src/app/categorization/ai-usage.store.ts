import type { TokenUsage } from './category-suggester';

/** One request to an AI provider, as it is counted: no user and no text, only the numbers. */
export interface AiUsageEntry {
  readonly provider: string;
  readonly model: string;
  readonly ok: boolean;
  /** Null when the provider gave no counts (a failed request usually gives none). */
  readonly usage: TokenUsage | null;
}

/** A day's totals for one provider and model. */
export interface AiUsageDay {
  /** UTC calendar day, YYYY-MM-DD: the day the providers' daily quotas reset by. */
  readonly day: string;
  readonly provider: string;
  readonly model: string;
  readonly requests: number;
  readonly failures: number;
  readonly promptTokens: number;
  readonly outputTokens: number;
}

/**
 * Daily AI usage totals, for watching cost and quota. Postgres in the app (one atomic upsert per
 * request, so instances counting at once never lose an increment), in memory in tests.
 */
export abstract class AiUsageStore {
  abstract record(entry: AiUsageEntry, now?: Date): Promise<void>;
  /** Days from `since` (inclusive), newest first. */
  abstract since(day: string): Promise<AiUsageDay[]>;
}

/** The UTC day of an instant, as YYYY-MM-DD. */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export class InMemoryAiUsageStore extends AiUsageStore {
  private readonly days = new Map<string, AiUsageDay>();

  async record(entry: AiUsageEntry, now = new Date()): Promise<void> {
    const day = utcDay(now);
    const key = `${day}|${entry.provider}|${entry.model}`;
    const row = this.days.get(key) ?? {
      day,
      provider: entry.provider,
      model: entry.model,
      requests: 0,
      failures: 0,
      promptTokens: 0,
      outputTokens: 0,
    };
    this.days.set(key, {
      ...row,
      requests: row.requests + 1,
      failures: row.failures + (entry.ok ? 0 : 1),
      promptTokens: row.promptTokens + (entry.usage?.promptTokens ?? 0),
      outputTokens: row.outputTokens + (entry.usage?.outputTokens ?? 0),
    });
  }

  async since(day: string): Promise<AiUsageDay[]> {
    return [...this.days.values()]
      .filter((row) => row.day >= day)
      .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  }
}
