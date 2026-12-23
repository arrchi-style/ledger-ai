import { categorizationOptionsFromEnv } from './categorization.options';

describe('categorizationOptionsFromEnv', () => {
  it('is off by default, so a deploy without AI settings still starts', () => {
    expect(categorizationOptionsFromEnv({})).toEqual({
      provider: 'none',
      model: null,
      ollamaUrl: null,
    });
  });

  it('defaults Ollama to the local server and a small model', () => {
    expect(categorizationOptionsFromEnv({ AI_PROVIDER: 'ollama' })).toEqual({
      provider: 'ollama',
      model: 'qwen3.5:4b',
      ollamaUrl: 'http://127.0.0.1:11434',
    });
  });

  it('takes the model and the server from the environment', () => {
    expect(
      categorizationOptionsFromEnv({
        AI_PROVIDER: 'ollama',
        AI_MODEL: 'gemma4:e4b',
        OLLAMA_URL: 'http://gpu-box:11434/',
      }),
    ).toMatchObject({ model: 'gemma4:e4b', ollamaUrl: 'http://gpu-box:11434' });
  });

  it('refuses an unknown provider', () => {
    expect(() => categorizationOptionsFromEnv({ AI_PROVIDER: 'gpt' })).toThrow(
      /AI_PROVIDER must be one of: none, fake, ollama/,
    );
  });

  it('refuses an OLLAMA_URL that is not http(s)', () => {
    expect(() =>
      categorizationOptionsFromEnv({
        AI_PROVIDER: 'ollama',
        OLLAMA_URL: 'localhost:11434',
      }),
    ).toThrow(/OLLAMA_URL must be an http\(s\) URL/);
  });

  it.each(['fake', 'ollama'])('refuses %s in production', (provider) => {
    expect(() =>
      categorizationOptionsFromEnv({
        NODE_ENV: 'production',
        AI_PROVIDER: provider,
      }),
    ).toThrow(new RegExp(`AI_PROVIDER=${provider} in production`));
  });

  it('allows none in production', () => {
    expect(
      categorizationOptionsFromEnv({ NODE_ENV: 'production' }).provider,
    ).toBe('none');
  });
});
