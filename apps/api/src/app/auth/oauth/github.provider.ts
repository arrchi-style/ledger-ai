import { displayName } from '../../users/user';
import type { ProviderIdentity } from '../auth.service';
import { fetchJson, OAuthCodeProvider, OAuthError } from './oauth-provider';

interface GithubEmail {
  email: string;
  primary: boolean;
  verified: boolean;
}

/**
 * GitHub OAuth App. GitHub's numeric user id is the stable key; the email comes from
 * /user/emails (the profile email may be hidden or unverified), and only a verified one counts.
 */
export class GithubProvider extends OAuthCodeProvider {
  readonly name = 'github' as const;

  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly http: typeof fetch = fetch,
  ) {
    super();
  }

  authorizeUrl(state: string, redirectUri: string): string {
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: redirectUri,
      scope: 'read:user user:email',
      state,
    });
    return `https://github.com/login/oauth/authorize?${params}`;
  }

  async identity(code: string, redirectUri: string): Promise<ProviderIdentity> {
    const token = await this.json<{ access_token?: string; error?: string }>(
      'https://github.com/login/oauth/access_token',
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          client_id: this.clientId,
          client_secret: this.clientSecret,
          code,
          redirect_uri: redirectUri,
        }),
      },
    );
    // GitHub answers 200 with { error } for a bad or used code.
    if (!token.access_token)
      throw new OAuthError(`GitHub token: ${token.error ?? 'no access_token'}`);

    const api = (path: string) =>
      this.json<unknown>(`https://api.github.com${path}`, {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token.access_token}`,
          'User-Agent': 'ledger-ai',
          'X-GitHub-Api-Version': '2022-11-28',
        },
      });
    const [user, emails] = await Promise.all([
      api('/user') as Promise<{ id?: number; name?: string; login?: string }>,
      api('/user/emails') as Promise<GithubEmail[]>,
    ]);
    if (typeof user.id !== 'number' || !Array.isArray(emails))
      throw new OAuthError('GitHub: unexpected user response');

    const verified = emails.filter((e) => e.verified);
    const chosen =
      verified.find((e) => e.primary) ?? verified[0] ?? emails[0] ?? null;
    return {
      provider: 'github',
      subject: String(user.id),
      email: chosen?.email ?? '',
      emailVerified: chosen?.verified === true,
      // The profile name is optional on GitHub; the login is always there.
      name: displayName(user.name) ?? displayName(user.login),
    };
  }

  private json<T>(url: string, init: RequestInit): Promise<T> {
    return fetchJson<T>(this.http, 'GitHub', url, init);
  }
}
