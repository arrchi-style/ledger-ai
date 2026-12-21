import type { OAuthProvider } from '../../users/user';
import type { ProviderIdentity } from '../auth.service';

/** The provider refused or answered something unusable: the sign-in fails, nothing is linked. */
export class OAuthError extends Error {}

/**
 * A provider signed in through the authorization code flow (GitHub, LinkedIn): the browser
 * goes to the provider, comes back with a one-time code, and the server trades it for the
 * identity with its client secret, which never leaves the server.
 */
export abstract class OAuthCodeProvider {
  abstract readonly name: OAuthProvider;
  /** Where to send the browser; `state` comes back unchanged and ties the callback to it. */
  abstract authorizeUrl(state: string, redirectUri: string): string;
  /** Trades the code from the callback for who signed in. Throws OAuthError. */
  abstract identity(
    code: string,
    redirectUri: string,
  ): Promise<ProviderIdentity>;
}
