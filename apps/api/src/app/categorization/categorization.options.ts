export const AI_PROVIDERS = ['none', 'fake', 'ollama'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

/** AI suggestion settings from the environment, checked once at startup. */
export interface CategorizationOptions {
  /** none: the feature is off (the default), so a deploy without AI settings still starts. */
  readonly provider: AiProvider;
  /** The model the provider runs. Null for none and fake. */
  readonly model: string | null;
  /** Where the Ollama server listens. Null unless the provider is ollama. */
  readonly ollamaUrl: string | null;
}

export const CATEGORIZATION_OPTIONS = Symbol('CATEGORIZATION_OPTIONS');

/**
 * About 4 GB in memory, so it fits a 16 GB laptop next to the app; a 4B model is enough to pick one of
 * eleven labels when the output is constrained to them. The eval (tools/) compares others.
 */
const DEFAULT_OLLAMA_MODEL = 'qwen3.5:4b';
const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';

/** Throws on a setting that would only fail on the first click: better a failed deploy. */
export function categorizationOptionsFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): CategorizationOptions {
  const production = env['NODE_ENV'] === 'production';
  const value = (name: string) => env[name]?.trim() || null;

  const provider = value('AI_PROVIDER') ?? 'none';
  if (!isAiProvider(provider))
    throw new Error(
      `AI_PROVIDER must be one of: ${AI_PROVIDERS.join(', ')} (got "${provider}")`,
    );
  if (production && (provider === 'fake' || provider === 'ollama'))
    throw new Error(
      `AI_PROVIDER=${provider} in production: ${
        provider === 'fake'
          ? 'every user would get made-up suggestions'
          : 'there is no Ollama server next to a serverless function'
      }. Use a hosted provider, or none.`,
    );

  switch (provider) {
    case 'none':
    case 'fake':
      return { provider, model: null, ollamaUrl: null };
    case 'ollama': {
      const ollamaUrl = (value('OLLAMA_URL') ?? DEFAULT_OLLAMA_URL).replace(
        /\/+$/,
        '',
      );
      if (!isHttpUrl(ollamaUrl))
        throw new Error(
          `OLLAMA_URL must be an http(s) URL (got "${ollamaUrl}")`,
        );
      return {
        provider,
        model: value('AI_MODEL') ?? DEFAULT_OLLAMA_MODEL,
        ollamaUrl,
      };
    }
  }
}

function isAiProvider(value: string): value is AiProvider {
  return (AI_PROVIDERS as readonly string[]).includes(value);
}

function isHttpUrl(value: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}
