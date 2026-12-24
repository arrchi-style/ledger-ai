/** Cloudflare Turnstile keys from the environment, checked once at startup. */
export interface CaptchaOptions {
  /** Public: the sign-up page renders the widget with it. */
  readonly siteKey: string;
  /** Private: the API sends it to Cloudflare with each token. */
  readonly secretKey: string;
}

export const CAPTCHA_OPTIONS = Symbol('CAPTCHA_OPTIONS');

/**
 * Null turns the check off (local runs, tests, e2e). Both keys or neither, and production needs
 * them: sign-up is open to anyone, so a deploy without the check would invite bots.
 */
export function captchaOptionsFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): CaptchaOptions | null {
  const siteKey = env['TURNSTILE_SITE_KEY']?.trim() || null;
  const secretKey = env['TURNSTILE_SECRET_KEY']?.trim() || null;
  if (siteKey && secretKey) return { siteKey, secretKey };
  if (siteKey || secretKey)
    throw new Error(
      'TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY must be set together',
    );
  if (env['NODE_ENV'] === 'production')
    throw new Error(
      'TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY must be set in production (CAPTCHA on sign-up)',
    );
  return null;
}
