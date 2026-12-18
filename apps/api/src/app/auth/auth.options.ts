/** Auth settings from the environment, injected so tests can set them without touching env. */
export interface AuthOptions {
  /**
   * Who may create an account: lowercased emails, or ['*'] for anyone. Empty = nobody.
   * Signing in to an existing account is never limited by this.
   */
  readonly allowedEmails: readonly string[];
  /** OAuth client id from Google Cloud Console; null turns Google sign-in off. */
  readonly googleClientId: string | null;
}

export const AUTH_OPTIONS = Symbol('AUTH_OPTIONS');

export function authOptionsFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): AuthOptions {
  return {
    allowedEmails: (env['ALLOWED_EMAILS'] ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
    googleClientId: env['GOOGLE_CLIENT_ID']?.trim() || null,
  };
}
