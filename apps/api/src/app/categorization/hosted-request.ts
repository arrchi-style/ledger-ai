/**
 * Settings shared by the hosted providers (Groq, Gemini), whose SDKs time out and retry for us.
 *
 * One attempt plus one retry, 20 s each: a passing hiccup (a 500, one burst over the per-minute
 * limit) gets a second chance, and the worst case (about 40 s plus a short back-off) still ends
 * inside Vercel's 60 s function limit. The SDK defaults (Groq: 1 min and 2 retries; Gemini: 5
 * attempts with up to 60 s between them) would not. A used-up daily quota does not come back in
 * seconds anyway: then the user is told to try later.
 */
export const HOSTED_TIMEOUT_MS = 20_000;
export const HOSTED_MAX_RETRIES = 1;

/**
 * Room for the answer (about 15 tokens per name, so 750 for 50 names) plus a little reasoning
 * the model may still do. A cap protects the free token quota from a runaway answer; hitting it
 * means the answer is cut off, which the adapters report as unavailable.
 */
export const HOSTED_MAX_OUTPUT_TOKENS = 4096;

/** The JSON Schema's name, which some APIs require next to the schema. */
export const SCHEMA_NAME = 'category_suggestions';
