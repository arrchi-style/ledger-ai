import { Logger } from '@nestjs/common';
import { AiUnavailableError } from './ai-unavailable.error';
import type { CategoryPrompt } from './category-prompt';
import { type LlmAnswer, LlmCategorySuggester } from './llm-category-suggester';

/**
 * A local model's first request loads it into memory (seconds for a few GB), later ones take
 * well under that. Kept below Vercel's 60 s function limit like every provider's timeout.
 */
export const OLLAMA_TIMEOUT_MS = 45_000;

/** The part of Ollama's /api/chat answer we use (stream: false). Durations are nanoseconds. */
interface OllamaChatResponse {
  readonly message?: { readonly content?: unknown };
  readonly done_reason?: string;
  readonly prompt_eval_count?: number;
  readonly eval_count?: number;
  readonly total_duration?: number;
  readonly load_duration?: number;
}

/**
 * Asks a model on a local Ollama server through its native API (docs.ollama.com/api/chat).
 * Plain fetch: one endpoint, no SDK needed. For development only: there is no Ollama next to a
 * serverless function, so production refuses this provider (categorization.options.ts).
 */
export class OllamaCategorySuggester extends LlmCategorySuggester {
  private readonly logger = new Logger(OllamaCategorySuggester.name);

  constructor(
    private readonly baseUrl: string,
    private readonly model: string,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly timeoutMs: number = OLLAMA_TIMEOUT_MS,
  ) {
    super();
  }

  protected async complete(prompt: CategoryPrompt): Promise<LlmAnswer> {
    const response = await this.post({
      model: this.model,
      messages: [
        {
          role: 'system',
          // Ollama advises repeating the schema as text: a small model follows it better.
          content: `${prompt.system}\n\nAnswer with JSON matching this schema:\n${JSON.stringify(prompt.schema)}`,
        },
        { role: 'user', content: prompt.user },
      ],
      // Constrained decoding: only tokens that keep the answer valid against the schema.
      format: prompt.schema,
      stream: false,
      // Picking a label needs no chain of thought; thinking would cost seconds of tokens.
      think: false,
      // The most likely token every time: the same names get the same answer.
      options: { temperature: 0 },
    });

    const answer = (await response.json()) as OllamaChatResponse;
    // Counts and timings only, never the prompt or the answer (they hold the user's merchants).
    this.logger.debug(
      `${this.model}: ${answer.prompt_eval_count ?? '?'} prompt + ${answer.eval_count ?? '?'} answer tokens, ` +
        `${nsToMs(answer.total_duration)} ms (load ${nsToMs(answer.load_duration)} ms)`,
    );
    if (answer.done_reason === 'length') {
      throw new AiUnavailableError(
        'provider',
        'The model stopped before the answer was complete (context or token limit)',
      );
    }
    const content = answer.message?.content;
    if (typeof content !== 'string') {
      throw new AiUnavailableError(
        'provider',
        'Ollama answered without content',
      );
    }
    return {
      text: content,
      usage:
        answer.prompt_eval_count === undefined ||
        answer.eval_count === undefined
          ? null
          : {
              promptTokens: answer.prompt_eval_count,
              outputTokens: answer.eval_count,
            },
    };
  }

  private async post(body: unknown): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        throw new AiUnavailableError(
          'timeout',
          `Ollama did not answer within ${this.timeoutMs} ms`,
          { cause: error },
        );
      }
      throw new AiUnavailableError(
        'provider',
        `Ollama is not reachable at ${this.baseUrl}: is it running?`,
        { cause: error },
      );
    }
    if (!response.ok) {
      throw new AiUnavailableError(
        'provider',
        response.status === 404
          ? `Ollama has no model "${this.model}": run ollama pull ${this.model}`
          : `Ollama answered HTTP ${response.status}`,
      );
    }
    return response;
  }
}

function nsToMs(ns: number | undefined): string {
  return ns === undefined ? '?' : String(Math.round(ns / 1e6));
}
