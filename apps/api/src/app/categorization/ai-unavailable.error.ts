/**
 * - quota: the provider's free tier is used up (HTTP 429) or our own daily limit is.
 * - timeout: no answer in time.
 * - provider: an outage or an answer we could not use.
 */
export type AiUnavailableReason = 'quota' | 'timeout' | 'provider';

/**
 * The AI provider cannot answer right now. Every adapter translates its own failures into this
 * one error, so the API turns any of them into the same "temporarily unavailable" response and
 * the feature degrades instead of breaking the page.
 */
export class AiUnavailableError extends Error {
  constructor(
    readonly reason: AiUnavailableReason,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'AiUnavailableError';
  }
}
