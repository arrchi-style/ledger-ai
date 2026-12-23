import {
  ApiError,
  FinishReason,
  GenerateContentResponse,
  ThinkingLevel,
} from '@google/genai';
import { AiUnavailableError } from './ai-unavailable.error';
import { CATEGORY_SUGGESTIONS_SCHEMA } from './category-prompt';
import {
  GeminiCategorySuggester,
  type GeminiGenerateContent,
} from './gemini-category-suggester';

const MODEL = 'gemini-3.8-flash';

/** A real response object, so the SDK's own `text` getter is what the adapter reads. */
function response(
  text: string,
  finishReason: FinishReason = FinishReason.STOP,
): GenerateContentResponse {
  return Object.assign(new GenerateContentResponse(), {
    candidates: [
      { content: { role: 'model', parts: [{ text }] }, finishReason },
    ],
    usageMetadata: {
      promptTokenCount: 900,
      candidatesTokenCount: 120,
      thoughtsTokenCount: 30,
    },
  });
}

function suggesterWith(generate: GeminiGenerateContent) {
  return new GeminiCategorySuggester(generate, MODEL);
}

describe('GeminiCategorySuggester', () => {
  it('asks for JSON constrained to the schema at temperature 0 and returns checked suggestions', async () => {
    const generate = vi.fn<GeminiGenerateContent>(async () =>
      response('{"suggestions":[{"id":0,"category":"health"}]}'),
    );

    await expect(
      suggesterWith(generate).suggest(['GUARDIAN PHARMACY']),
    ).resolves.toEqual({
      suggestions: [{ description: 'GUARDIAN PHARMACY', category: 'health' }],
      // Thinking counts as output: both are billed.
      usage: { promptTokens: 900, outputTokens: 150 },
    });
    const params = generate.mock.calls[0][0];
    expect(params.model).toBe(MODEL);
    expect(params.contents).toContain('"name":"GUARDIAN PHARMACY"');
    expect(params.config).toMatchObject({
      responseMimeType: 'application/json',
      responseJsonSchema: CATEGORY_SUGGESTIONS_SCHEMA,
      temperature: 0,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    });
  });

  it.each([
    [
      'a rate limit or used-up free quota',
      new ApiError({ message: 'RESOURCE_EXHAUSTED', status: 429 }),
      'quota',
    ],
    [
      'a wrong key',
      new ApiError({ message: 'API key not valid', status: 400 }),
      'provider',
    ],
    [
      'a timeout',
      Object.assign(new Error('aborted'), { name: 'AbortError' }),
      'timeout',
    ],
    ['no connection', new TypeError('fetch failed'), 'provider'],
  ])('turns %s into AiUnavailableError(%s)', async (_, error, reason) => {
    const generate = vi.fn<GeminiGenerateContent>(async () => {
      throw error;
    });

    await expect(suggesterWith(generate).suggest(['A'])).rejects.toMatchObject({
      constructor: AiUnavailableError,
      reason,
    });
  });

  it('fails as unavailable when the answer was cut off by the token limit', async () => {
    const generate = vi.fn<GeminiGenerateContent>(async () =>
      response('{"suggestions":[', FinishReason.MAX_TOKENS),
    );

    await expect(suggesterWith(generate).suggest(['A'])).rejects.toThrow(
      'stopped before the answer was complete',
    );
  });

  it('fails as unavailable when Gemini blocks the request', async () => {
    const blocked = Object.assign(new GenerateContentResponse(), {
      promptFeedback: { blockReason: 'SAFETY' },
    });
    const generate = vi.fn<GeminiGenerateContent>(async () => blocked);

    await expect(suggesterWith(generate).suggest(['A'])).rejects.toThrow(
      'Gemini blocked the request (SAFETY)',
    );
  });
});
