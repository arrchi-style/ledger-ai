export const AI_PROVIDERS = [
  'none',
  'fake',
  'ollama',
  'groq',
  'gemini',
] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

/**
 * AI suggestion settings from the environment, checked once at startup. One shape per provider,
 * so a provider's own settings are always there when it is picked (no "may be null" checks).
 */
export type CategorizationOptions =
  /** The feature is off (the default), so a deploy without AI settings still starts. */
  | { readonly provider: 'none' }
  | { readonly provider: 'fake' }
  | {
      readonly provider: 'ollama';
      readonly model: string;
      /** Where the Ollama server listens. */
      readonly ollamaUrl: string;
    }
  | {
      readonly provider: 'groq' | 'gemini';
      readonly model: string;
      readonly apiKey: string;
    };

export const CATEGORIZATION_OPTIONS = Symbol('CATEGORIZATION_OPTIONS');

/**
 * Defaults per provider, each picked for "free and good enough to choose one of eleven labels":
 * - Ollama: about 4 GB in memory, so it fits a 16 GB laptop next to the app.
 * - Groq: the smaller open-weights GPT, with strict structured output on Groq's free plan.
 * - Gemini: a Flash model, free of charge without a billing account.
 * The eval (tools/categorization-eval.ts) compares others.
 */
const DEFAULT_MODEL: Readonly<Record<'ollama' | 'groq' | 'gemini', string>> = {
  ollama: 'qwen3.5:4b',
  groq: 'openai/gpt-oss-20b',
  gemini: 'gemini-3.8-flash',
};
const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
const API_KEY_VARIABLE = { groq: 'GROQ_API_KEY', gemini: 'GEMINI_API_KEY' };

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
      }. Use groq, gemini or none.`,
    );

  switch (provider) {
    case 'none':
    case 'fake':
      return { provider };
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
        model: value('AI_MODEL') ?? DEFAULT_MODEL.ollama,
        ollamaUrl,
      };
    }
    case 'groq':
    case 'gemini': {
      const variable = API_KEY_VARIABLE[provider];
      const apiKey = value(variable);
      if (!apiKey) throw new Error(`AI_PROVIDER=${provider} needs ${variable}`);
      return {
        provider,
        model: value('AI_MODEL') ?? DEFAULT_MODEL[provider],
        apiKey,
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
