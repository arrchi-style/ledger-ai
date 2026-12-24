import { Logger } from '@nestjs/common';
import {
  ApiError,
  FinishReason,
  type GenerateContentParameters,
  type GenerateContentResponse,
  ThinkingLevel,
} from '@google/genai';
import { AiUnavailableError } from './ai-unavailable.error';
import type { CategoryPrompt } from './category-prompt';
import { HOSTED_MAX_OUTPUT_TOKENS } from './hosted-request';
import { type LlmAnswer, LlmCategorySuggester } from './llm-category-suggester';

/** The one SDK call the adapter makes; the module binds it to a configured GoogleGenAI client. */
export type GeminiGenerateContent = (
  params: GenerateContentParameters,
) => Promise<GenerateContentResponse>;

/**
 * Google Gemini through the Gemini API (an AI Studio key). Its free tier needs no billing
 * account, but Google may use free-tier prompts to improve its products, and apps serving users
 * in the EEA, the UK or Switzerland must use the paid tier: the privacy page says so when this
 * provider is on.
 */
export class GeminiCategorySuggester extends LlmCategorySuggester {
  private readonly logger = new Logger(GeminiCategorySuggester.name);

  constructor(
    private readonly generateContent: GeminiGenerateContent,
    private readonly model: string,
  ) {
    super();
  }

  protected async complete(prompt: CategoryPrompt): Promise<LlmAnswer> {
    let response: GenerateContentResponse;
    try {
      response = await this.generateContent({
        model: this.model,
        contents: prompt.user,
        config: {
          systemInstruction: prompt.system,
          // Structured output: JSON only, constrained to the schema (Gemini supports the subset
          // the shared schema uses: object, array, integer, string enum, required).
          responseMimeType: 'application/json',
          responseJsonSchema: prompt.schema,
          temperature: 0,
          // Picking a label needs little reasoning, and thinking tokens are billed output. LOW,
          // not MINIMAL: the Flash models answer MINIMAL with HTTP 400 (checked live).
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          maxOutputTokens: HOSTED_MAX_OUTPUT_TOKENS,
        },
      });
    } catch (error) {
      throw toUnavailable(error);
    }

    const usage = response.usageMetadata;
    this.logger.debug(
      `${this.model}: ${usage?.promptTokenCount ?? '?'} prompt + ${usage?.candidatesTokenCount ?? '?'} answer + ` +
        `${usage?.thoughtsTokenCount ?? 0} thinking tokens`,
    );
    if (response.promptFeedback?.blockReason) {
      throw new AiUnavailableError(
        'provider',
        `Gemini blocked the request (${response.promptFeedback.blockReason})`,
      );
    }
    if (response.candidates?.[0]?.finishReason === FinishReason.MAX_TOKENS) {
      throw new AiUnavailableError(
        'provider',
        'The model stopped before the answer was complete (token limit)',
      );
    }
    const text = response.text;
    if (!text) {
      throw new AiUnavailableError('provider', 'Gemini answered without text');
    }
    return {
      text,
      // Gemini counts thinking apart from the answer; both are billed output.
      usage:
        usage?.promptTokenCount === undefined
          ? null
          : {
              promptTokens: usage.promptTokenCount,
              outputTokens:
                (usage.candidatesTokenCount ?? 0) +
                (usage.thoughtsTokenCount ?? 0),
            },
    };
  }
}

function toUnavailable(error: unknown): AiUnavailableError {
  if (error instanceof ApiError) {
    return error.status === 429
      ? new AiUnavailableError(
          'quota',
          'Gemini rate limit or free quota reached',
          {
            cause: error,
          },
        )
      : new AiUnavailableError(
          'provider',
          `Gemini answered HTTP ${error.status}`,
          {
            cause: error,
          },
        );
  }
  // The SDK aborts a request that runs past httpOptions.timeout.
  if (
    error instanceof Error &&
    (error.name === 'AbortError' || error.name === 'TimeoutError')
  ) {
    return new AiUnavailableError('timeout', 'Gemini did not answer in time', {
      cause: error,
    });
  }
  return new AiUnavailableError('provider', 'Gemini is not reachable', {
    cause: error,
  });
}
