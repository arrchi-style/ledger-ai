import { displayName } from '../../users/user';
import type { ProviderIdentity } from '../auth.service';
import { fetchJson, OAuthCodeProvider, OAuthError } from './oauth-provider';

interface GoogleUserInfo {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
}

/**
 * Google through OpenID Connect, the same redirect flow as GitHub and LinkedIn, so its button is
 * ours (no Google script or iframe on the page). `sub` is the same id Google put in the ID
 * tokens of the earlier one-tap button, so accounts linked then keep working.
 */
export class GoogleProvider extends OAuthCodeProvider {
  readonly name = 'google' as const;

  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly http: typeof fetch = fetch,
  ) {
    super();
  }

  authorizeUrl(state: string, redirectUri: string): string {
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.clientId,
      redirect_uri: redirectUri,
      scope: 'openid email profile',
      state,
      // Lets someone with several Google accounts pick one instead of using the last.
      prompt: 'select_account',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
  }

  async identity(code: string, redirectUri: string): Promise<ProviderIdentity> {
    const token = await fetchJson<{ access_token?: string }>(
      this.http,
      'Google',
      'https://oauth2.googleapis.com/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          client_id: this.clientId,
          client_secret: this.clientSecret,
        }).toString(),
      },
    );
    if (!token.access_token)
      throw new OAuthError('Google token: no access_token');

    const user = await fetchJson<GoogleUserInfo>(
      this.http,
      'Google',
      'https://openidconnect.googleapis.com/v1/userinfo',
      { headers: { Authorization: `Bearer ${token.access_token}` } },
    );
    if (!user.sub) throw new OAuthError('Google: userinfo without sub');
    return {
      provider: 'google',
      subject: user.sub,
      email: user.email ?? '',
      emailVerified: user.email_verified === true && !!user.email,
      name: displayName(user.name),
    };
  }
}
