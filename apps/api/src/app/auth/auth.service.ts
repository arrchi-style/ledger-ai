import type { Locale } from '@ledger-ai/shared/models';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash } from 'node:crypto';
import { EmailSender, type EmailMessage } from '../email/email-sender';
import { EMAIL_OPTIONS, type EmailOptions } from '../email/email.options';
import { normalizeEmail, type OAuthProvider, type User } from '../users/user';
import { UserExistsError, UsersRepository } from '../users/users.repository';
import { AUTH_OPTIONS, type AuthOptions } from './auth.options';
import { GoogleTokenVerifier } from './google-token-verifier';
import { JwtPayload } from './jwt-auth.guard';
import { DUMMY_HASH, hashPassword, verifyPassword } from './password';
import { alreadyRegisteredMail, verifyEmailMail } from './verification-mail';

export interface AuthConfig {
  readonly googleClientId: string | null;
  /** Whether the sign-up form is worth showing. */
  readonly registration: 'open' | 'closed';
}

type Tokens = { accessToken: string };

/** Who a provider says signed in. */
export interface ProviderIdentity {
  readonly provider: OAuthProvider;
  /** The provider's stable account id. */
  readonly subject: string;
  readonly email: string;
  /** Whether the provider checked that the person owns the email. */
  readonly emailVerified: boolean;
}

/** Codes the web app turns into its own text and actions (a resend button). */
export type AuthErrorCode = 'email-not-verified' | 'invalid-verification-link';

const VERIFY_PURPOSE = 'verify-email';
interface VerifyEmailClaims {
  sub: string;
  email: string;
  purpose: typeof VERIFY_PURPOSE;
  /** Which password the link confirms: a later sign-up with the same email voids older links. */
  pwd: string;
}

const passwordFingerprint = (hash: string | null) =>
  createHash('sha256')
    .update(hash ?? '')
    .digest('base64url')
    .slice(0, 16);

/**
 * Accounts: email + password, sign-in providers (Google; GitHub and LinkedIn share the same
 * path), and the read-only demo. Every way in ends in the same
 * short-lived JWT, so the rest of the API does not care how the user signed in.
 *
 * A password account counts only once its email is confirmed by a link sent there. Otherwise
 * anyone could sign up with someone else's address, and a later provider sign-in by the real
 * owner, which links on the same email, would open the stranger's account.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly users: UsersRepository,
    private readonly google: GoogleTokenVerifier,
    private readonly email: EmailSender,
    @Inject(AUTH_OPTIONS) private readonly options: AuthOptions,
    @Inject(EMAIL_OPTIONS) private readonly emailOptions: EmailOptions,
  ) {}

  config(): AuthConfig {
    const { registration, googleClientId } = this.options;
    return { googleClientId, registration };
  }

  /**
   * Sends a confirmation link and signs no one in. The answer is the same whether the email is
   * new, waiting for confirmation or already registered, so it does not tell which emails exist;
   * the mailbox owner learns which case it was.
   */
  async register(
    email: string,
    password: string,
    locale: Locale = 'en',
  ): Promise<void> {
    this.assertRegistrationOpen();
    const normalized = normalizeEmail(email);
    // Hash first in every case: equal timing whether or not the email is taken.
    const passwordHash = await hashPassword(password);
    const existing = await this.users.findByEmail(normalized);

    if (!existing) {
      let user: User;
      try {
        user = await this.users.create({ email: normalized, passwordHash });
      } catch (e) {
        // A parallel sign-up with the same email won the race: its mail is on the way.
        if (e instanceof UserExistsError) return;
        throw e;
      }
      return this.sendVerification(user, locale);
    }
    if (existing.isDemo) return;
    if (existing.emailVerifiedAt)
      return this.send(
        alreadyRegisteredMail(normalized, locale, this.emailOptions.appUrl),
      );
    // Still unconfirmed, so nobody has proven they own it: the latest password counts.
    return this.sendVerification(
      await this.users.setPasswordHash(existing.id, passwordHash),
      locale,
    );
  }

  /** Always answers the same; a mail goes out only to an account waiting for confirmation. */
  async resendVerification(
    email: string,
    locale: Locale = 'en',
  ): Promise<void> {
    const user = await this.users.findByEmail(normalizeEmail(email));
    if (!user || user.isDemo || user.emailVerifiedAt) return;
    try {
      await this.sendVerification(user, locale);
    } catch (e) {
      // An error here would tell that the account exists: log it, answer as usual.
      this.logger.error(`Could not resend a confirmation: ${String(e)}`);
    }
  }

  /** The link from the confirmation mail: confirms the email and signs in. Works when reopened. */
  async verifyEmail(token: string): Promise<Tokens> {
    let claims: VerifyEmailClaims;
    try {
      claims = await this.jwt.verifyAsync<VerifyEmailClaims>(token, {
        secret: this.options.emailTokenSecret,
      });
    } catch {
      throw invalidLink();
    }
    const user =
      claims.purpose === VERIFY_PURPOSE
        ? await this.users.findById(claims.sub)
        : null;
    if (!user || user.email !== claims.email) throw invalidLink();
    if (user.emailVerifiedAt) return this.issue(user);
    if (claims.pwd !== passwordFingerprint(user.passwordHash))
      throw invalidLink();
    return this.issue(await this.users.markEmailVerified(user.id));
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
    // Only after the password matched, so this tells nothing to someone guessing.
    if (!user.emailVerifiedAt)
      throw new ForbiddenException(
        errorBody(
          403,
          'email-not-verified',
          'Confirm your email first: open the link we sent you.',
        ),
      );
    return this.issue(user);
  }

  async loginWithGoogle(credential: string): Promise<Tokens> {
    const clientId = this.options.googleClientId;
    if (!clientId)
      throw new NotFoundException('Google sign-in is not configured');
    // The verifier refuses a token whose email Google has not verified.
    const { sub, email } = await this.google.verify(credential, clientId);
    return this.loginWithIdentity({
      provider: 'google',
      subject: sub,
      email,
      emailVerified: true,
    });
  }

  /**
   * Every provider ends here (Google, GitHub, LinkedIn): the provider account if it is linked,
   * else the account with the same email, else a new one.
   */
  async loginWithIdentity(identity: ProviderIdentity): Promise<Tokens> {
    const { provider, subject } = identity;
    const linked = await this.users.findByOAuth({ provider, subject });
    if (linked) return this.issue(linked);

    // Linking or creating by email trusts the provider that the person owns it.
    if (!identity.emailVerified)
      throw new UnauthorizedException(
        'Your email is not verified with this provider. Verify it there, or sign up with email.',
      );
    const email = normalizeEmail(identity.email);

    // Same email, registered earlier (password or another provider): the provider has proven
    // the person owns this address, so its account is linked to it.
    const byEmail = await this.users.findByEmail(email);
    if (byEmail?.isDemo)
      throw new ForbiddenException('This account cannot use this sign-in');
    if (byEmail) {
      const owned = await this.claimUnconfirmed(byEmail);
      await this.users.linkOAuth(owned.id, { provider, subject });
      return this.issue(owned);
    }

    this.assertRegistrationOpen();
    return this.issue(
      await this.users.create({
        email,
        oauth: { provider, subject },
        emailVerifiedAt: new Date(),
      }),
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

  setLocale(userId: string, locale: Locale): Promise<void> {
    return this.users.setLocale(userId, locale);
  }

  /**
   * A provider just proved this email belongs to the person signing in. An account waiting for
   * confirmation was never used (it cannot sign in), and its password may be a stranger's:
   * drop it and count the email as confirmed.
   */
  private async claimUnconfirmed(user: User): Promise<User> {
    if (user.emailVerifiedAt) return user;
    await this.users.setPasswordHash(user.id, null);
    return this.users.markEmailVerified(user.id);
  }

  private assertRegistrationOpen(): void {
    if (this.options.registration === 'closed')
      throw new ForbiddenException(
        'Sign-up is closed for now. Try the demo instead.',
      );
  }

  private async sendVerification(user: User, locale: Locale): Promise<void> {
    const claims: VerifyEmailClaims = {
      sub: user.id,
      email: user.email,
      purpose: VERIFY_PURPOSE,
      pwd: passwordFingerprint(user.passwordHash),
    };
    const token = await this.jwt.signAsync(claims, {
      secret: this.options.emailTokenSecret,
      expiresIn: '24h',
    });
    await this.send(
      verifyEmailMail(user.email, locale, this.emailOptions.appUrl, token),
    );
  }

  private async send(message: EmailMessage): Promise<void> {
    try {
      await this.email.send(message);
    } catch (e) {
      this.logger.error(`Could not send an email: ${String(e)}`);
      throw new ServiceUnavailableException(
        'Could not send the email. Please try again in a few minutes.',
      );
    }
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

/** Nest sends an object passed to an exception as the response body, as is. */
function errorBody(statusCode: number, code: AuthErrorCode, message: string) {
  return { statusCode, code, message };
}

const invalidLink = () =>
  new BadRequestException(
    errorBody(
      400,
      'invalid-verification-link',
      'This confirmation link is invalid or has expired. Ask for a new one.',
    ),
  );
