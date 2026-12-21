export const EMAIL_PROVIDERS = ['console', 'resend'] as const;
export type EmailProvider = (typeof EMAIL_PROVIDERS)[number];

/** Email settings from the environment, checked once at startup. */
export interface EmailOptions {
  readonly provider: EmailProvider;
  readonly resendApiKey: string | null;
  /** The sender, e.g. `Ledger AI <noreply@example.com>` or `onboarding@resend.dev`. */
  readonly from: string | null;
  /** Where the web app runs, for links in emails. No trailing slash. */
  readonly appUrl: string;
}

export const EMAIL_OPTIONS = Symbol('EMAIL_OPTIONS');

const DEV_APP_URL = 'http://localhost:4200';

/** Throws on a setting that would break sign-up later: better a failed deploy than lost emails. */
export function emailOptionsFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): EmailOptions {
  const production = env['NODE_ENV'] === 'production';
  const value = (name: string) => env[name]?.trim() || null;

  const provider = value('EMAIL_PROVIDER') ?? 'console';
  if (!(EMAIL_PROVIDERS as readonly string[]).includes(provider))
    throw new Error(
      `EMAIL_PROVIDER must be one of: ${EMAIL_PROVIDERS.join(', ')} (got "${provider}")`,
    );
  if (provider === 'console' && production)
    throw new Error(
      'EMAIL_PROVIDER=console in production: nobody could confirm their email. Set it to resend.',
    );

  const resendApiKey = value('RESEND_API_KEY');
  const from = value('MAIL_FROM');
  if (provider === 'resend' && (!resendApiKey || !from))
    throw new Error('EMAIL_PROVIDER=resend needs RESEND_API_KEY and MAIL_FROM');

  const rawUrl = value('APP_URL');
  if (!rawUrl && production)
    throw new Error('APP_URL must be set in production (links in emails)');
  const appUrl = (rawUrl ?? DEV_APP_URL).replace(/\/+$/, '');
  if (!isHttpUrl(appUrl))
    throw new Error(`APP_URL must be an http(s) URL (got "${appUrl}")`);

  return { provider: provider as EmailProvider, resendApiKey, from, appUrl };
}

function isHttpUrl(value: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}
