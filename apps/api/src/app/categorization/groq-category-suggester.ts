import { Logger } from '@nestjs/common';
import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  RateLimitError,
} from 'groq-sdk';
import type {
  ChatCompletion,
  ChatCompletionCreateParamsNonStreaming,
} from 'groq-sdk/resources/chat/completions';
import { AiUnavailableError } from './ai-unavailable.error';
import type { CategoryPrompt } from './category-prompt';
import { HOSTED_MAX_OUTPUT_TOKENS, SCHEMA_NAME } from './hosted-request';
import { type LlmAnswer, LlmCategorySuggester } from './llm-category-suggester';

/** The one SDK call the adapter makes; the module binds it to a configured Groq client. */
export type GroqCreateCompletion = (
  params: ChatCompletionCreateParamsNonStreaming,
) => Promise<ChatCompletion>;

/**
 * Groq (console.groq.com): open-weights models on fast inference hardware, with a free plan.
 * Its API follows OpenAI's chat completions, so this adapter is also the template for any
 * OpenAI-compatible provider.
 */
export class GroqCategorySuggester extends LlmCategorySuggester {
  private readonly logger = new Logger(GroqCategorySuggester.name);

  constructor(
    private readonly createCompletion: GroqCreateCompletion,
    private readonly model: string,
  ) {
    super();
  }

  protected async complete(prompt: CategoryPrompt): Promise<LlmAnswer> {
    let completion: ChatCompletion;
    try {
      completion = await this.createCompletion({
        model: this.model,
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user },
        ],
        // Strict: constrained decoding on the models that support it (gpt-oss); every property
        // required and no additional ones, which the shared schema already follows.
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: SCHEMA_NAME,
            schema: prompt.schema,
            strict: true,
          },
        },
        temperature: 0,
        // gpt-oss always reasons a little; "low" keeps it short. Reasoning tokens count against
        // the free per-minute and per-day token limits like any other.
        reasoning_effort: 'low',
        include_reasoning: false,
        max_completion_tokens: HOSTED_MAX_OUTPUT_TOKENS,
      });
    } catch (error) {
      throw toUnavailable(error);
    }

    const usage = completion.usage;
    this.logger.debug(
      `${this.model}: ${usage?.prompt_tokens ?? '?'} prompt + ${usage?.completion_tokens ?? '?'} answer tokens`,
    );
    const choice = completion.choices[0];
    if (choice?.finish_reason === 'length') {
      throw new AiUnavailableError(
        'provider',
        'The model stopped before the answer was complete (token limit)',
      );
    }
    const content = choice?.message.content;
    if (typeof content !== 'string') {
      throw new AiUnavailableError('provider', 'Groq answered without content');
    }
    return {
      text: content,
      // completion_tokens includes the hidden reasoning tokens, which count against the quota.
      usage: usage
        ? {
            promptTokens: usage.prompt_tokens,
            outputTokens: usage.completion_tokens,
          }
        : null,
    };
  }
}

/** The SDK's typed errors, most specific first: a timeout is also a connection error. */
function toUnavailable(error: unknown): AiUnavailableError {
  if (error instanceof RateLimitError) {
    return new AiUnavailableError(
      'quota',
      'Groq rate limit or free quota reached',
      {
        cause: error,
      },
    );
  }
  if (error instanceof APIConnectionTimeoutError) {
    return new AiUnavailableError('timeout', 'Groq did not answer in time', {
      cause: error,
    });
  }
  if (error instanceof APIConnectionError) {
    return new AiUnavailableError('provider', 'Groq is not reachable', {
      cause: error,
    });
  }
  if (error instanceof APIError) {
    // 401: a wrong GROQ_API_KEY; 400: a request the model rejects (e.g. a schema it cannot follow).
    return new AiUnavailableError(
      'provider',
      `Groq answered HTTP ${error.status ?? '?'}`,
      { cause: error },
    );
  }
  return new AiUnavailableError('provider', 'Groq request failed', {
    cause: error,
  });
}
