import { AiUnavailableError } from './ai-unavailable.error';
import { CATEGORY_SUGGESTIONS_SCHEMA } from './category-prompt';
import { OllamaCategorySuggester } from './ollama-category-suggester';

const URL_BASE = 'http://127.0.0.1:11434';
const MODEL = 'qwen3.5:4b';

function chatAnswer(content: string, extra: object = {}): Response {
  return Response.json({
    message: { role: 'assistant', content },
    done: true,
    done_reason: 'stop',
    ...extra,
  });
}

function suggesterWith(fetchFn: typeof fetch, timeoutMs?: number) {
  return new OllamaCategorySuggester(URL_BASE, MODEL, fetchFn, timeoutMs);
}

describe('OllamaCategorySuggester', () => {
  it('asks /api/chat with the schema as structured output and returns checked suggestions', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      chatAnswer('{"suggestions":[{"id":0,"category":"groceries"}]}', {
        prompt_eval_count: 931,
        eval_count: 25,
      }),
    );

    await expect(
      suggesterWith(fetchFn).suggest(['SILPO KYIV']),
    ).resolves.toEqual({
      suggestions: [{ description: 'SILPO KYIV', category: 'groceries' }],
      usage: { promptTokens: 931, outputTokens: 25 },
    });

    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(`${URL_BASE}/api/chat`);
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({
      model: MODEL,
      format: CATEGORY_SUGGESTIONS_SCHEMA,
      stream: false,
      think: false,
      options: { temperature: 0 },
    });
    expect(body.messages.map((m: { role: string }) => m.role)).toEqual([
      'system',
      'user',
    ]);
    expect(body.messages[1].content).toContain('"name":"SILPO KYIV"');
  });

  it('names the missing model and how to get it', async () => {
    const fetchFn = vi.fn<typeof fetch>(
      async () => new Response('{"error":"model not found"}', { status: 404 }),
    );

    await expect(suggesterWith(fetchFn).suggest(['A'])).rejects.toThrow(
      `run ollama pull ${MODEL}`,
    );
  });

  it('fails as unavailable when the server is not running', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => {
      throw new TypeError('fetch failed');
    });

    await expect(suggesterWith(fetchFn).suggest(['A'])).rejects.toMatchObject({
      constructor: AiUnavailableError,
      reason: 'provider',
      message: expect.stringContaining('is it running?'),
    });
  });

  it('fails as a timeout when the model takes too long', async () => {
    const fetchFn = vi.fn<typeof fetch>(
      (_, init) =>
        new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener('abort', () =>
            reject(init.signal?.reason),
          ),
        ),
    );

    await expect(
      suggesterWith(fetchFn, 10).suggest(['A']),
    ).rejects.toMatchObject({
      constructor: AiUnavailableError,
      reason: 'timeout',
    });
  });

  it('fails as unavailable when the answer was cut off by the token limit', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      chatAnswer('{"suggestions":[{"id":0,', { done_reason: 'length' }),
    );

    await expect(suggesterWith(fetchFn).suggest(['A'])).rejects.toMatchObject({
      reason: 'provider',
      message: expect.stringContaining(
        'stopped before the answer was complete',
      ),
    });
  });

  it('fails as unavailable on a server error', async () => {
    const fetchFn = vi.fn<typeof fetch>(
      async () => new Response('boom', { status: 500 }),
    );

    await expect(suggesterWith(fetchFn).suggest(['A'])).rejects.toThrow(
      'Ollama answered HTTP 500',
    );
  });
});
