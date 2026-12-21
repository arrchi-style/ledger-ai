import { displayName } from '../../users/user';
import type { ProviderIdentity } from '../auth.service';
import { fetchJson, OAuthCodeProvider, OAuthError } from './oauth-provider';

interface LinkedinUserInfo {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
}

/**
 * LinkedIn's "Sign In with LinkedIn using OpenID Connect": scopes openid, profile, email; the
 * identity comes from the userinfo endpoint (`sub` is the stable key, `email_verified` says
 * whether LinkedIn checked the address).
 */
export class LinkedinProvider extends OAuthCodeProvider {
  readonly name = 'linkedin' as const;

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
      scope: 'openid profile email',
      state,
    });
    return `https://www.linkedin.com/oauth/v2/authorization?${params}`;
  }

  async identity(code: string, redirectUri: string): Promise<ProviderIdentity> {
    const token = await fetchJson<{ access_token?: string }>(
      this.http,
      'LinkedIn',
      'https://www.linkedin.com/oauth/v2/accessToken',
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
      throw new OAuthError('LinkedIn token: no access_token');

    const user = await fetchJson<LinkedinUserInfo>(
      this.http,
      'LinkedIn',
      'https://api.linkedin.com/v2/userinfo',
      { headers: { Authorization: `Bearer ${token.access_token}` } },
    );
    if (!user.sub) throw new OAuthError('LinkedIn: userinfo without sub');
    return {
      provider: 'linkedin',
      subject: user.sub,
      email: user.email ?? '',
      // Only an explicit true counts: a missing claim is not a verified email.
      emailVerified: user.email_verified === true && !!user.email,
      name: displayName(user.name),
    };
  }
}
