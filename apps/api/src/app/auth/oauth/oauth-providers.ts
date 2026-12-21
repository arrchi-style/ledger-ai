import type { OAuthProvider } from '../../users/user';
import type { AuthOptions } from '../auth.options';
import { GithubProvider } from './github.provider';
import { LinkedinProvider } from './linkedin.provider';
import type { OAuthCodeProvider } from './oauth-provider';

/** The code-flow providers this deploy has credentials for; the others have no button. */
export class OAuthProviders {
  private readonly byName: ReadonlyMap<OAuthProvider, OAuthCodeProvider>;

  constructor(providers: readonly OAuthCodeProvider[]) {
    this.byName = new Map(providers.map((p) => [p.name, p]));
  }

  static fromOptions({ github, linkedin }: AuthOptions): OAuthProviders {
    return new OAuthProviders([
      ...(github
        ? [new GithubProvider(github.clientId, github.clientSecret)]
        : []),
      ...(linkedin
        ? [new LinkedinProvider(linkedin.clientId, linkedin.clientSecret)]
        : []),
    ]);
  }

  get(name: string): OAuthCodeProvider | null {
    return this.byName.get(name as OAuthProvider) ?? null;
  }

  names(): OAuthProvider[] {
    return [...this.byName.keys()];
  }
}
