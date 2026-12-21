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

/** One JSON request to a provider; a network error or a non-2xx answer is an OAuthError. */
export async function fetchJson<T>(
  http: typeof fetch,
  provider: string,
  url: string,
  init: RequestInit = {},
): Promise<T> {
  let res: Response;
  try {
    res = await http(url, init);
  } catch (e) {
    throw new OAuthError(`${provider} unreachable: ${String(e)}`);
  }
  if (!res.ok) throw new OAuthError(`${provider} ${url}: HTTP ${res.status}`);
  return (await res.json()) as T;
}
