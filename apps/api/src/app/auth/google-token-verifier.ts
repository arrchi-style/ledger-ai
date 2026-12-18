import { Injectable, UnauthorizedException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';

export interface GoogleIdentity {
  /** Google's stable account id. */
  readonly sub: string;
  readonly email: string;
}

/** Abstract so tests can fake Google; the real one checks the token's signature. */
export abstract class GoogleTokenVerifier {
  abstract verify(idToken: string, clientId: string): Promise<GoogleIdentity>;
}

/**
 * Verifies a Google ID token (the JWT the "Sign in with Google" button hands to the page):
 * signature against Google's public keys, issuer, expiry, and audience = OUR client id.
 * The audience check matters: a token issued to another app must not sign anyone in here.
 */
@Injectable()
export class GoogleAuthLibraryVerifier extends GoogleTokenVerifier {
  private readonly client = new OAuth2Client();

  async verify(idToken: string, clientId: string): Promise<GoogleIdentity> {
    let payload;
    try {
      const ticket = await this.client.verifyIdToken({
        idToken,
        audience: clientId,
      });
      payload = ticket.getPayload();
    } catch {
      throw new UnauthorizedException('Invalid Google token');
    }
    // An unverified email could belong to someone else: never link or create on it.
    if (!payload?.sub || !payload.email || payload.email_verified !== true) {
      throw new UnauthorizedException('Google account email is not verified');
    }
    return { sub: payload.sub, email: payload.email };
  }
}
