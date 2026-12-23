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
import { JwtPayload } from './jwt-auth.guard';
import { DUMMY_HASH, hashPassword, verifyPassword } from './password';
import { SessionsService } from './sessions/sessions.service';
import {
  alreadyRegisteredMail,
  resetPasswordMail,
  verifyEmailMail,
} from './verification-mail';

export interface AuthConfig {
  /** Whether the sign-up form is worth showing. */
  readonly registration: 'open' | 'closed';
}

export interface Tokens {
  readonly accessToken: string;
  /** For the httpOnly cookie, never the response body. Absent for the demo and inside a rotation's grace. */
  readonly refreshToken?: string;
}

/** Who a provider says signed in. */
export interface ProviderIdentity {
  readonly provider: OAuthProvider;
  /** The provider's stable account id. */
  readonly subject: string;
  readonly email: string;
  /** Whether the provider checked that the person owns the email. */
  readonly emailVerified: boolean;
  /** The person's name there (see displayName), when the provider gives one. */
  readonly name?: string;
}

/** Codes the web app turns into its own text and actions (a resend button). */
export type AuthErrorCode =
  | 'email-not-verified'
  | 'invalid-verification-link'
  | 'invalid-reset-link'
  | 'wrong-confirmation';

const VERIFY_PURPOSE = 'verify-email';
interface VerifyEmailClaims {
  sub: string;
  email: string;
  purpose: typeof VERIFY_PURPOSE;
  /** Which password the link confirms: a later sign-up with the same email voids older links. */
  pwd: string;
}

const RESET_PURPOSE = 'reset-password';
interface ResetPasswordClaims {
  sub: string;
  email: string;
  purpose: typeof RESET_PURPOSE;
  /** The password the link replaces: once it changes, the link is spent (single use). */
  pwd: string;
}

const passwordFingerprint = (hash: string | null) =>
  createHash('sha256')
    .update(hash ?? '')
    .digest('base64url')
    .slice(0, 16);

/**
 * Accounts: email + password, sign-in providers (Google, GitHub, LinkedIn), and the read-only
 * demo. Every way in ends in the same
 * short-lived JWT, so the rest of the API does not care how the user signed in, plus a refresh
 * token (a session per device) that gets a new JWT when it expires, so an installed app stays
 * signed in. The demo gets no session: anyone may open it, and it needs no keeping.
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
    private readonly sessions: SessionsService,
    private readonly email: EmailSender,
    @Inject(AUTH_OPTIONS) private readonly options: AuthOptions,
    @Inject(EMAIL_OPTIONS) private readonly emailOptions: EmailOptions,
  ) {}

  config(): AuthConfig {
    return { registration: this.options.registration };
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

  /**
   * Mails a link to set a new password. Always answers the same, so it does not tell which emails
   * have an account; an account that only signs in with a provider gets a link too, and the new
   * password becomes a second way in.
   */
  async requestPasswordReset(
    email: string,
    locale: Locale = 'en',
  ): Promise<void> {
    const user = await this.users.findByEmail(normalizeEmail(email));
    if (!user || user.isDemo) return;
    const claims: ResetPasswordClaims = {
      sub: user.id,
      email: user.email,
      purpose: RESET_PURPOSE,
      pwd: passwordFingerprint(user.passwordHash),
    };
    try {
      const token = await this.jwt.signAsync(claims, {
        secret: this.options.emailTokenSecret,
        expiresIn: '1h',
      });
      await this.email.send(
        resetPasswordMail(user.email, locale, this.emailOptions.appUrl, token),
      );
    } catch (e) {
      // An error here would tell that the account exists: log it, answer as usual.
      this.logger.error(`Could not send a password reset: ${String(e)}`);
    }
  }

  /**
   * The link from the reset mail: sets the new password, signs out every other device (whoever
   * knew the old password is out), and signs in here. Opening the link proves the mailbox, so an
   * account still waiting for confirmation counts as confirmed.
   */
  async resetPassword(token: string, password: string): Promise<Tokens> {
    let claims: ResetPasswordClaims;
    try {
      claims = await this.jwt.verifyAsync<ResetPasswordClaims>(token, {
        secret: this.options.emailTokenSecret,
      });
    } catch {
      throw invalidResetLink();
    }
    // A confirmation link is signed with the same key: the purpose keeps the two apart.
    const user =
      claims.purpose === RESET_PURPOSE
        ? await this.users.findById(claims.sub)
        : null;
    if (
      !user ||
      user.isDemo ||
      user.email !== claims.email ||
      claims.pwd !== passwordFingerprint(user.passwordHash)
    )
      throw invalidResetLink();

    let updated = await this.users.setPasswordHash(
      user.id,
      await hashPassword(password),
    );
    if (!updated.emailVerifiedAt)
      updated = await this.users.markEmailVerified(user.id);
    await this.sessions.endAll(user.id);
    this.logger.log('Password reset');
    return this.issue(updated);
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

  /**
   * Every provider ends here (Google, GitHub, LinkedIn): the provider account if it is linked,
   * else the account with the same email, else a new one.
   */
  async loginWithIdentity(identity: ProviderIdentity): Promise<Tokens> {
    const { provider, subject } = identity;
    const linked = await this.users.findByOAuth({ provider, subject });
    if (linked) return this.issue(await this.fillName(linked, identity));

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
      return this.issue(await this.fillName(owned, identity));
    }

    this.assertRegistrationOpen();
    return this.issue(
      await this.users.create({
        email,
        oauth: { provider, subject },
        emailVerifiedAt: new Date(),
        ...(identity.name && { name: identity.name }),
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

  /**
   * A new access token for the device's refresh token. The claims are read from the account
   * again, so a language or name changed since the sign-in shows up.
   */
  async refresh(refreshToken: string): Promise<Tokens> {
    const refreshed = await this.sessions.refresh(refreshToken);
    const user = refreshed && (await this.users.findById(refreshed.userId));
    if (!refreshed || !user || user.isDemo) throw new UnauthorizedException();
    return {
      accessToken: await this.accessToken(user),
      ...(refreshed.token ? { refreshToken: refreshed.token } : {}),
    };
  }

  /** Ends this device's session. The access token in memory runs out by itself (15 min). */
  logout(refreshToken: string): Promise<void> {
    return this.sessions.end(refreshToken);
  }

  setLocale(userId: string, locale: Locale): Promise<void> {
    return this.users.setLocale(userId, locale);
  }

  /**
   * What the account page needs to ask for: the password, the email, or either (an account with a
   * password and a provider: its owner signs in with Google and may not remember the password).
   */
  async account(userId: string): Promise<{
    email: string;
    hasPassword: boolean;
    hasProvider: boolean;
  }> {
    const user = await this.users.findById(userId);
    if (!user) throw new UnauthorizedException();
    return {
      email: user.email,
      hasPassword: user.passwordHash !== null,
      hasProvider: await this.users.hasOAuth(user.id),
    };
  }

  /**
   * Erases the account and all its data (transactions, rules, P2P orders, sign-in links,
   * sessions) for good. The person confirms once more, so a stray click cannot do it: with the
   * password, or with the account's email typed by hand when the account has no password or a
   * sign-in provider is linked (someone who signs in with Google need not remember a password).
   */
  async deleteAccount(
    userId: string,
    confirm: { password?: string; email?: string },
  ): Promise<void> {
    const user = await this.users.findById(userId);
    if (!user) return;
    if (user.isDemo) throw new ForbiddenException('The demo cannot be deleted');
    const emailAllowed =
      !user.passwordHash || (await this.users.hasOAuth(user.id));
    const byEmail =
      emailAllowed &&
      confirm.email !== undefined &&
      normalizeEmail(confirm.email) === user.email;
    const byPassword =
      !byEmail &&
      !!user.passwordHash &&
      confirm.password !== undefined &&
      (await verifyPassword(confirm.password, user.passwordHash));
    if (!byEmail && !byPassword)
      throw new ForbiddenException(
        errorBody(
          403,
          'wrong-confirmation',
          !user.passwordHash
            ? 'The email does not match.'
            : emailAllowed
              ? 'Neither the password nor the email matches.'
              : 'The password does not match.',
        ),
      );
    await this.users.delete(user.id);
    this.logger.log('Account deleted');
  }

  /**
   * The first name a provider gives is kept: a later sign-in through another provider (a GitHub
   * login instead of the full name on Google) does not change what the header shows.
   */
  private async fillName(
    user: User,
    identity: ProviderIdentity,
  ): Promise<User> {
    if (user.name || !identity.name) return user;
    return this.users.setName(user.id, identity.name);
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
    const accessToken = await this.accessToken(user);
    if (user.isDemo) return { accessToken };
    return { accessToken, refreshToken: await this.sessions.start(user.id) };
  }

  private accessToken(user: User): Promise<string> {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      demo: user.isDemo,
      ...(user.locale ? { locale: user.locale } : {}),
      ...(user.name ? { name: user.name } : {}),
    };
    return this.jwt.signAsync(payload);
  }
}

/** Nest sends an object passed to an exception as the response body, as is. */
function errorBody(statusCode: number, code: AuthErrorCode, message: string) {
  return { statusCode, code, message };
}

const invalidResetLink = () =>
  new BadRequestException(
    errorBody(
      400,
      'invalid-reset-link',
      'This reset link is invalid, expired or already used. Ask for a new one.',
    ),
  );

const invalidLink = () =>
  new BadRequestException(
    errorBody(
      400,
      'invalid-verification-link',
      'This confirmation link is invalid or has expired. Ask for a new one.',
    ),
  );
