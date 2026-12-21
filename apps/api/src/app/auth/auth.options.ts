import { createHmac } from 'node:crypto';

/** Auth settings from the environment, injected so tests can set them without touching env. */
export interface AuthOptions {
  /**
   * Anyone may sign up ('open'). 'closed' is the emergency switch (spam, abuse): no new
   * accounts, while existing ones keep signing in.
   */
  readonly registration: 'open' | 'closed';
  /** OAuth client id from Google Cloud Console; null turns Google sign-in off. */
  readonly googleClientId: string | null;
  /**
   * Signs email confirmation links. A key of its own, so such a link can never be used as an
   * access token, which the guard checks with the JWT secret.
   */
  readonly emailTokenSecret: string;
  /** GitHub OAuth App credentials; null turns GitHub sign-in off. */
  readonly github: OAuthClient | null;
  /** LinkedIn app credentials (Sign In with LinkedIn using OpenID Connect); null turns it off. */
  readonly linkedin: OAuthClient | null;
}

export interface OAuthClient {
  readonly clientId: string;
  readonly clientSecret: string;
}

export const AUTH_OPTIONS = Symbol('AUTH_OPTIONS');

export function authOptionsFromEnv(
  jwtSecret: string,
  env: NodeJS.ProcessEnv = process.env,
): AuthOptions {
  const registration = env['REGISTRATION']?.trim() || 'open';
  if (registration !== 'open' && registration !== 'closed')
    throw new Error(
      `REGISTRATION must be open or closed (got "${registration}")`,
    );
  return {
    registration,
    github: oauthClient(env, 'GITHUB'),
    linkedin: oauthClient(env, 'LINKEDIN'),
    googleClientId: env['GOOGLE_CLIENT_ID']?.trim() || null,
    emailTokenSecret: createHmac('sha256', jwtSecret)
      .update('verify-email')
      .digest('base64url'),
  };
}

/** Both or neither: a half-configured provider would show a button that always fails. */
function oauthClient(
  env: NodeJS.ProcessEnv,
  prefix: string,
): OAuthClient | null {
  const clientId = env[`${prefix}_CLIENT_ID`]?.trim() || null;
  const clientSecret = env[`${prefix}_CLIENT_SECRET`]?.trim() || null;
  if (!clientId && !clientSecret) return null;
  if (!clientId || !clientSecret)
    throw new Error(
      `${prefix}_CLIENT_ID and ${prefix}_CLIENT_SECRET must be set together`,
    );
  return { clientId, clientSecret };
}
