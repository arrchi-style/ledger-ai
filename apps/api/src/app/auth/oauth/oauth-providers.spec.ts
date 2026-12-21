import type { AuthOptions } from '../auth.options';
import { GithubProvider } from './github.provider';
import { LinkedinProvider } from './linkedin.provider';
import { OAuthProviders } from './oauth-providers';

const base: AuthOptions = {
  registration: 'open',
  googleClientId: null,
  emailTokenSecret: 'x',
  github: null,
  linkedin: null,
};
const client = { clientId: 'id', clientSecret: 'secret' };

describe('OAuthProviders', () => {
  it('has only the providers with credentials', () => {
    expect(OAuthProviders.fromOptions(base).names()).toEqual([]);
    const both = OAuthProviders.fromOptions({
      ...base,
      github: client,
      linkedin: client,
    });
    expect(both.names()).toEqual(['github', 'linkedin']);
    expect(both.get('github')).toBeInstanceOf(GithubProvider);
    expect(both.get('linkedin')).toBeInstanceOf(LinkedinProvider);
    expect(both.get('google')).toBeNull(); // Google signs in with an ID token, not a redirect
  });
});
