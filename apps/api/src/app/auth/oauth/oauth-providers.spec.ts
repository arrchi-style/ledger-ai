import type { AuthOptions } from '../auth.options';
import { GithubProvider } from './github.provider';
import { GoogleProvider } from './google.provider';
import { LinkedinProvider } from './linkedin.provider';
import { OAuthProviders } from './oauth-providers';

const base: AuthOptions = {
  registration: 'open',
  google: null,
  emailTokenSecret: 'x',
  github: null,
  linkedin: null,
};
const client = { clientId: 'id', clientSecret: 'secret' };

describe('OAuthProviders', () => {
  it('has only the providers with credentials', () => {
    expect(OAuthProviders.fromOptions(base).names()).toEqual([]);
    const all = OAuthProviders.fromOptions({
      ...base,
      google: client,
      github: client,
      linkedin: client,
    });
    expect(all.names()).toEqual(['google', 'github', 'linkedin']); // button order
    expect(all.get('google')).toBeInstanceOf(GoogleProvider);
    expect(all.get('github')).toBeInstanceOf(GithubProvider);
    expect(all.get('linkedin')).toBeInstanceOf(LinkedinProvider);
    expect(
      OAuthProviders.fromOptions({ ...base, github: client }).get('google'),
    ).toBeNull();
  });
});
