import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  RateLimitError,
} from 'groq-sdk';
import type { ChatCompletion } from 'groq-sdk/resources/chat/completions';
import { AiUnavailableError } from './ai-unavailable.error';
import { CATEGORY_SUGGESTIONS_SCHEMA } from './category-prompt';
import {
  GroqCategorySuggester,
  type GroqCreateCompletion,
} from './groq-category-suggester';

const MODEL = 'openai/gpt-oss-20b';

function completion(
  content: string | null,
  finishReason: 'stop' | 'length' = 'stop',
): ChatCompletion {
  return {
    id: 'chatcmpl-test',
    object: 'chat.completion',
    created: 0,
    model: MODEL,
    choices: [
      {
        index: 0,
        finish_reason: finishReason,
        logprobs: null,
        message: { role: 'assistant', content },
      },
    ],
    usage: { prompt_tokens: 900, completion_tokens: 120, total_tokens: 1020 },
  };
}

function suggesterWith(create: GroqCreateCompletion) {
  return new GroqCategorySuggester(create, MODEL);
}

describe('GroqCategorySuggester', () => {
  it('asks for strict structured output at temperature 0 and returns checked suggestions', async () => {
    const create = vi.fn<GroqCreateCompletion>(async () =>
      completion('{"suggestions":[{"id":0,"category":"transport"}]}'),
    );

    await expect(suggesterWith(create).suggest(['BOLT.EU'])).resolves.toEqual({
      suggestions: [{ description: 'BOLT.EU', category: 'transport' }],
      usage: { promptTokens: 900, outputTokens: 120 },
    });
    expect(create.mock.calls[0][0]).toMatchObject({
      model: MODEL,
      response_format: {
        type: 'json_schema',
        json_schema: { schema: CATEGORY_SUGGESTIONS_SCHEMA, strict: true },
      },
      temperature: 0,
      reasoning_effort: 'low',
    });
  });

  it.each([
    [
      'a rate limit or used-up free quota',
      new RateLimitError(429, undefined, 'Rate limit reached', new Headers()),
      'quota',
    ],
    ['a timeout', new APIConnectionTimeoutError(), 'timeout'],
    [
      'no connection',
      new APIConnectionError({ message: 'Connection error.' }),
      'provider',
    ],
    [
      'a wrong key',
      new APIError(401, undefined, 'Invalid API Key', new Headers()),
      'provider',
    ],
  ])('turns %s into AiUnavailableError(%s)', async (_, error, reason) => {
    const create = vi.fn<GroqCreateCompletion>(async () => {
      throw error;
    });

    await expect(suggesterWith(create).suggest(['A'])).rejects.toMatchObject({
      constructor: AiUnavailableError,
      reason,
    });
  });

  it('fails as unavailable when the answer was cut off by the token limit', async () => {
    const create = vi.fn<GroqCreateCompletion>(async () =>
      completion('{"suggestions":[', 'length'),
    );

    await expect(suggesterWith(create).suggest(['A'])).rejects.toThrow(
      'stopped before the answer was complete',
    );
  });

  it('fails as unavailable on an answer without content', async () => {
    const create = vi.fn<GroqCreateCompletion>(async () => completion(null));

    await expect(suggesterWith(create).suggest(['A'])).rejects.toThrow(
      'Groq answered without content',
    );
  });
});
