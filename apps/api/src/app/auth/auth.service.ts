import type { Locale } from '@ledger-ai/shared/models';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { normalizeEmail, type User } from '../users/user';
import { UserExistsError, UsersRepository } from '../users/users.repository';
import { AUTH_OPTIONS, type AuthOptions } from './auth.options';
import { GoogleTokenVerifier } from './google-token-verifier';
import { JwtPayload } from './jwt-auth.guard';
import { DUMMY_HASH, hashPassword, verifyPassword } from './password';

export interface AuthConfig {
  readonly googleClientId: string | null;
  /** Whether the sign-up form is worth showing. */
  readonly registration: 'open' | 'invite-only' | 'closed';
}

type Tokens = { accessToken: string };

/**
 * Accounts: email + password, Google, and the read-only demo. Every way in ends in the same
 * short-lived JWT, so the rest of the API does not care how the user signed in.
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly jwt: JwtService,
    private readonly users: UsersRepository,
    private readonly google: GoogleTokenVerifier,
    @Inject(AUTH_OPTIONS) private readonly options: AuthOptions,
  ) {}

  config(): AuthConfig {
    const { allowedEmails, googleClientId } = this.options;
    return {
      googleClientId,
      registration: allowedEmails.includes('*')
        ? 'open'
        : allowedEmails.length > 0
          ? 'invite-only'
          : 'closed',
    };
  }

  async register(email: string, password: string): Promise<Tokens> {
    const normalized = normalizeEmail(email);
    this.assertMayRegister(normalized);
    try {
      const user = await this.users.create({
        email: normalized,
        passwordHash: await hashPassword(password),
      });
      return this.issue(user);
    } catch (e) {
      // Only reachable for an allowed email, so this reveals nothing to strangers.
      if (e instanceof UserExistsError)
        throw new ConflictException(
          'This email is already registered. Sign in instead.',
        );
      throw e;
    }
  }

  async login(email: string, password: string): Promise<Tokens> {
    const user = await this.users.findByEmail(normalizeEmail(email));
    // Always run scrypt, even for an unknown email or a Google-only account: equal timing,
    // and the same message, so the response does not tell which emails exist.
    const valid = await verifyPassword(
      password,
      user?.passwordHash ?? (await DUMMY_HASH),
    );
    if (!user?.passwordHash || !valid)
      throw new UnauthorizedException('Invalid credentials');
    return this.issue(user);
  }

  async loginWithGoogle(credential: string): Promise<Tokens> {
    const clientId = this.options.googleClientId;
    if (!clientId)
      throw new NotFoundException('Google sign-in is not configured');
    const { sub, email } = await this.google.verify(credential, clientId);
    const normalized = normalizeEmail(email);

    const bySub = await this.users.findByGoogleSub(sub);
    if (bySub) return this.issue(bySub);

    // Same email, registered with a password earlier: Google has verified the person owns
    // this address, so the Google account is linked to it.
    const byEmail = await this.users.findByEmail(normalized);
    if (byEmail && !byEmail.isDemo)
      return this.issue(await this.users.linkGoogle(byEmail.id, sub));
    if (byEmail)
      throw new ForbiddenException('This account cannot use Google sign-in');

    this.assertMayRegister(normalized);
    return this.issue(
      await this.users.create({ email: normalized, googleSub: sub }),
    );
  }

  /** The showcase: no password, read-only (enforced by JwtAuthGuard via the `demo` claim). */
  async loginDemo(): Promise<Tokens> {
    const demo = await this.users.findDemo();
    if (!demo)
      throw new NotFoundException(
        'The demo is not set up (run npm run db:seed)',
      );
    return this.issue(demo);
  }

  private assertMayRegister(email: string): void {
    const allowed = this.options.allowedEmails;
    if (!allowed.includes('*') && !allowed.includes(email)) {
      throw new ForbiddenException(
        'Sign-up is by invitation only. Try the demo instead.',
      );
    }
  }

  setLocale(userId: string, locale: Locale): Promise<void> {
    return this.users.setLocale(userId, locale);
  }

  private async issue(user: User): Promise<Tokens> {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      demo: user.isDemo,
      ...(user.locale ? { locale: user.locale } : {}),
    };
    return { accessToken: await this.jwt.signAsync(payload) };
  }
}
