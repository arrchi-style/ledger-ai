import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { EmailSender, type EmailMessage } from '../email/email-sender';
import type { EmailOptions } from '../email/email.options';
import { InMemoryUsersRepository } from '../users/in-memory-users.repository';
import { DEMO_USER_ID, type User } from '../users/user';
import type { AuthOptions } from './auth.options';
import { AuthService } from './auth.service';
import { InMemorySessionsRepository } from './sessions/in-memory-sessions.repository';
import { SessionsService } from './sessions/sessions.service';
import type { JwtPayload } from './jwt-auth.guard';

const jwt = new JwtService({ secret: 'test-secret' });
const demo: User = {
  id: DEMO_USER_ID,
  email: 'demo@ledger.local',
  passwordHash: null,
  isDemo: true,
  emailVerifiedAt: new Date(),
};

/** What Google's userinfo says after a sign-in: a verified email. */
const google = (subject: string, email: string, name?: string) => ({
  provider: 'google' as const,
  subject,
  email,
  emailVerified: true,
  name,
});

/** Keeps what would have been sent. */
class Outbox extends EmailSender {
  readonly sent: EmailMessage[] = [];
  failing = false;

  async send(message: EmailMessage): Promise<void> {
    if (this.failing) throw new Error('provider down');
    this.sent.push(message);
  }

  /** The token from the newest confirmation link to `to`. */
  linkToken(to: string): string {
    const mail = this.sent.filter((m) => m.to === to).at(-1);
    const token = mail?.text.match(/verify-email#token=(\S+)/)?.[1];
    if (!token) throw new Error(`No confirmation link to ${to}`);
    return token;
  }

  /** The token from the newest password reset link to `to`. */
  resetToken(to: string): string {
    const mail = this.sent.filter((m) => m.to === to).at(-1);
    const token = mail?.text.match(/reset-password#token=(\S+)/)?.[1];
    if (!token) throw new Error(`No reset link to ${to}`);
    return token;
  }
}

const emailOptions: EmailOptions = {
  provider: 'console',
  resendApiKey: null,
  from: null,
  appUrl: 'https://ledger.example',
};
const PW = 'long enough pw';

describe('AuthService', () => {
  let users: InMemoryUsersRepository;
  let outbox: Outbox;
  let sessions: SessionsService;

  const make = (options: Partial<AuthOptions> = {}) =>
    new AuthService(
      jwt,
      users,
      sessions,
      outbox,
      {
        registration: 'open',
        google: null,
        emailTokenSecret: 'email-secret',
        github: null,
        linkedin: null,
        ...options,
      },
      emailOptions,
    );
  const claims = async (p: Promise<{ accessToken: string }>) =>
    jwt.verifyAsync<JwtPayload>((await p).accessToken);
  /** Sign-up all the way: the form, then the link from the mail. */
  const signUp = async (auth: AuthService, email: string, pw = PW) => {
    await auth.register(email, pw);
    return claims(
      auth.verifyEmail(outbox.linkToken(email.trim().toLowerCase())),
    );
  };

  beforeEach(() => {
    users = new InMemoryUsersRepository([demo]);
    outbox = new Outbox();
    sessions = new SessionsService(new InMemorySessionsRepository());
  });

  describe('register + confirm + login', () => {
    it('mails a link, which confirms the email and signs in; the password works after', async () => {
      const auth = make();
      await auth.register(' Me@Example.com ', PW, 'uk');

      const [mail] = outbox.sent;
      expect(mail.to).toBe('me@example.com');
      expect(mail.subject).toBe('Підтвердіть email для Ledger AI');
      expect(mail.text).toContain(
        'https://ledger.example/uk/verify-email#token=',
      );

      const confirmed = await claims(
        auth.verifyEmail(outbox.linkToken('me@example.com')),
      );
      expect(confirmed).toMatchObject({ email: 'me@example.com', demo: false });
      const signedIn = await claims(auth.login('ME@example.com', PW));
      expect(signedIn.sub).toBe(confirmed.sub);
    });

    it('refuses the password until the email is confirmed, telling why only after the password matched', async () => {
      const auth = make();
      await auth.register('me@example.com', PW);

      await expect(auth.login('me@example.com', PW)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(auth.login('me@example.com', PW)).rejects.toMatchObject({
        response: { code: 'email-not-verified' },
      });
      await expect(
        auth.login('me@example.com', 'wrong password'),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('lets a confirmation link be opened twice', async () => {
      const auth = make();
      const first = await signUp(auth, 'me@example.com');
      const again = await claims(
        auth.verifyEmail(outbox.linkToken('me@example.com')),
      );
      expect(again.sub).toBe(first.sub);
    });

    it('answers a sign-up for a registered email the same, and mails the owner a sign-in link instead', async () => {
      const auth = make();
      await signUp(auth, 'me@example.com');

      await expect(
        auth.register('me@example.com', 'another password'),
      ).resolves.toBeUndefined();

      const last = outbox.sent.at(-1);
      expect(last?.subject).toBe('You already have a Ledger AI account');
      expect(last?.text).toContain('https://ledger.example/login');
      // The old password still works, the new one does not.
      await expect(auth.login('me@example.com', PW)).resolves.toBeTruthy();
      await expect(
        auth.login('me@example.com', 'another password'),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('keeps the latest password of an unconfirmed sign-up and voids the older links', async () => {
      const auth = make();
      await auth.register('me@example.com', 'first password');
      const oldLink = outbox.linkToken('me@example.com');
      await auth.register('me@example.com', 'second password');

      await expect(auth.verifyEmail(oldLink)).rejects.toMatchObject({
        response: { code: 'invalid-verification-link' },
      });
      await auth.verifyEmail(outbox.linkToken('me@example.com'));
      await expect(
        auth.login('me@example.com', 'second password'),
      ).resolves.toBeTruthy();
      await expect(
        auth.login('me@example.com', 'first password'),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('sends nothing for the demo email, and answers the same', async () => {
      await expect(
        make().register('demo@ledger.local', PW),
      ).resolves.toBeUndefined();
      expect(outbox.sent).toEqual([]);
    });

    it('refuses sign-up when registration is closed', async () => {
      await expect(
        make({ registration: 'closed' }).register('me@example.com', PW),
      ).rejects.toThrow(ForbiddenException);
      expect(outbox.sent).toEqual([]);
    });

    it('says so when the mail cannot be sent', async () => {
      outbox.failing = true;
      await expect(make().register('me@example.com', PW)).rejects.toThrow(
        ServiceUnavailableException,
      );
    });

    it('gives the same answer for a wrong password, an unknown email and a passwordless account', async () => {
      const auth = make();
      await signUp(auth, 'me@example.com');
      for (const [email, password] of [
        ['me@example.com', 'wrong password'],
        ['nobody@example.com', PW],
        ['demo@ledger.local', ''],
      ]) {
        await expect(auth.login(email, password)).rejects.toThrow(
          new UnauthorizedException('Invalid credentials'),
        );
      }
    });
  });

  describe('confirmation links', () => {
    const invalid = { response: { code: 'invalid-verification-link' } };

    it('refuses garbage, an expired link and one signed with another key', async () => {
      const auth = make();
      await auth.register('me@example.com', PW);
      const { sub } = jwt.decode<{ sub: string }>(
        outbox.linkToken('me@example.com'),
      );
      const forged = (secret: string, expiresIn: number) =>
        jwt.signAsync(
          { sub, email: 'me@example.com', purpose: 'verify-email', pwd: 'x' },
          { secret, expiresIn },
        );

      await expect(auth.verifyEmail('not-a-token')).rejects.toMatchObject(
        invalid,
      );
      await expect(
        auth.verifyEmail(await forged('email-secret', -10)),
      ).rejects.toThrow(BadRequestException);
      await expect(
        auth.verifyEmail(await forged('test-secret', 3600)),
      ).rejects.toMatchObject(invalid);
    });

    it('never accepts an access token as a link', async () => {
      const auth = make();
      const { accessToken } = await auth.loginDemo();
      await expect(auth.verifyEmail(accessToken)).rejects.toMatchObject(
        invalid,
      );
    });

    it('resends only to an account waiting for confirmation, answering the same for any email', async () => {
      const auth = make();
      await auth.register('pending@example.com', PW);
      await signUp(auth, 'done@example.com');
      const before = outbox.sent.length;

      await auth.resendVerification('pending@example.com', 'en');
      await auth.resendVerification('done@example.com');
      await auth.resendVerification('nobody@example.com');
      await auth.resendVerification('demo@ledger.local');

      expect(outbox.sent.slice(before).map((m) => m.to)).toEqual([
        'pending@example.com',
      ]);
      outbox.failing = true;
      await expect(
        auth.resendVerification('pending@example.com'),
      ).resolves.toBeUndefined();
    });
  });

  describe('password reset', () => {
    const invalid = { response: { code: 'invalid-reset-link' } };
    const NEW_PW = 'a brand new password';

    it('mails a link that sets a new password and signs in; the old password stops working', async () => {
      const auth = make();
      const { sub } = await signUp(auth, 'erin@test.local');

      await auth.requestPasswordReset(' Erin@Test.local ', 'uk');
      const mail = outbox.sent.at(-1)!;
      expect(mail.to).toBe('erin@test.local');
      expect(mail.text).toContain(
        'https://ledger.example/uk/reset-password#token=',
      );

      const signedIn = await claims(
        auth.resetPassword(outbox.resetToken('erin@test.local'), NEW_PW),
      );
      expect(signedIn.sub).toBe(sub);
      await expect(auth.login('erin@test.local', PW)).rejects.toThrow(
        UnauthorizedException,
      );
      await expect(
        auth.login('erin@test.local', NEW_PW),
      ).resolves.toHaveProperty('accessToken');
    });

    it('works once: the link is spent when the password changes', async () => {
      const auth = make();
      await signUp(auth, 'erin@test.local');
      await auth.requestPasswordReset('erin@test.local');
      const token = outbox.resetToken('erin@test.local');

      await auth.resetPassword(token, NEW_PW);

      await expect(
        auth.resetPassword(token, 'yet another password'),
      ).rejects.toMatchObject(invalid);
    });

    it('signs out every other device', async () => {
      const auth = make();
      await signUp(auth, 'erin@test.local');
      const { refreshToken } = await auth.login('erin@test.local', PW);
      await auth.requestPasswordReset('erin@test.local');

      const { refreshToken: fresh } = await auth.resetPassword(
        outbox.resetToken('erin@test.local'),
        NEW_PW,
      );

      await expect(auth.refresh(refreshToken!)).rejects.toThrow(
        UnauthorizedException,
      );
      await expect(auth.refresh(fresh!)).resolves.toHaveProperty('accessToken');
    });

    it('answers the same for an unknown email and the demo, sending nothing', async () => {
      const auth = make();
      await auth.requestPasswordReset('nobody@test.local');
      await auth.requestPasswordReset(demo.email);
      expect(outbox.sent).toHaveLength(0);
    });

    it('answers the same when the mail cannot be sent, so nothing tells the account exists', async () => {
      const auth = make();
      await signUp(auth, 'erin@test.local');
      outbox.failing = true;
      await expect(
        auth.requestPasswordReset('erin@test.local'),
      ).resolves.toBeUndefined();
    });

    it('gives a provider-only account a password as a second way in', async () => {
      const auth = make();
      await auth.loginWithIdentity(google('g-1', 'gina@test.local'));
      await auth.requestPasswordReset('gina@test.local');

      await auth.resetPassword(outbox.resetToken('gina@test.local'), NEW_PW);

      await expect(
        auth.login('gina@test.local', NEW_PW),
      ).resolves.toHaveProperty('accessToken');
    });

    it('confirms an account still waiting for confirmation: the link proves the mailbox', async () => {
      const auth = make();
      await auth.register('erin@test.local', PW);
      await auth.requestPasswordReset('erin@test.local');

      await auth.resetPassword(outbox.resetToken('erin@test.local'), NEW_PW);

      await expect(
        auth.login('erin@test.local', NEW_PW),
      ).resolves.toHaveProperty('accessToken');
    });

    it('refuses garbage, an expired link, a confirmation link and an access token', async () => {
      const auth = make();
      await auth.register('erin@test.local', PW);
      const confirmation = outbox.linkToken('erin@test.local');
      const { sub } = jwt.decode<{ sub: string }>(confirmation);
      const expired = await jwt.signAsync(
        { sub, email: 'erin@test.local', purpose: 'reset-password', pwd: 'x' },
        { secret: 'email-secret', expiresIn: -10 },
      );
      const { accessToken } = await auth.loginDemo();

      for (const token of ['not-a-token', expired, confirmation, accessToken])
        await expect(auth.resetPassword(token, NEW_PW)).rejects.toMatchObject(
          invalid,
        );
    });
  });

  describe('Google', () => {
    it('creates a confirmed account and finds it by sub next time', async () => {
      const auth = make();
      const first = await claims(
        auth.loginWithIdentity(google('g-1', 'me@example.com')),
      );
      expect((await users.findById(first.sub))?.emailVerifiedAt).toBeInstanceOf(
        Date,
      );
      // Email changed on Google's side: still the same account, matched by sub.
      const again = await claims(
        auth.loginWithIdentity(google('g-1', 'new@example.com')),
      );
      expect(again.sub).toBe(first.sub);
    });

    it('links Google to a confirmed password account with the same email, keeping the password', async () => {
      const auth = make();
      const byPassword = await signUp(auth, 'me@example.com');
      const byGoogle = await claims(
        auth.loginWithIdentity(google('g-1', 'Me@Example.com')),
      );
      expect(byGoogle.sub).toBe(byPassword.sub);
      await expect(auth.login('me@example.com', PW)).resolves.toBeTruthy();
    });

    it('takes over an unconfirmed sign-up for its email and drops the password a stranger may have set', async () => {
      const auth = make();
      await auth.register('me@example.com', "a stranger's password");

      const byGoogle = await claims(
        auth.loginWithIdentity(google('g-1', 'me@example.com')),
      );

      const user = await users.findById(byGoogle.sub);
      expect(user?.passwordHash).toBeNull();
      expect(users.links.get('google:g-1')).toBe(byGoogle.sub);
      expect(user?.emailVerifiedAt).toBeInstanceOf(Date);
      await expect(
        auth.login('me@example.com', "a stranger's password"),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('creates no new account when registration is closed, but existing ones still sign in', async () => {
      const open = make();
      await open.loginWithIdentity(google('g-1', 'me@example.com'));
      const closed = make({ registration: 'closed' });

      await expect(
        closed.loginWithIdentity(google('g-2', 'stranger@example.com')),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        closed.loginWithIdentity(google('g-1', 'me@example.com')),
      ).resolves.toHaveProperty('accessToken');
    });

    it('never signs anyone into the demo account through Google', async () => {
      await expect(
        make().loginWithIdentity(google('g-3', 'demo@ledger.local')),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('any provider (loginWithIdentity)', () => {
    const github = (subject: string, email: string, emailVerified = true) => ({
      provider: 'github' as const,
      subject,
      email,
      emailVerified,
    });

    it('links several providers to one account through the shared email', async () => {
      const auth = make();
      const byGoogle = await claims(
        auth.loginWithIdentity(google('g-1', 'me@example.com')),
      );
      const byGithub = await claims(
        auth.loginWithIdentity(github('12345', 'ME@example.com')),
      );
      expect(byGithub.sub).toBe(byGoogle.sub);
      expect(users.links.get('github:12345')).toBe(byGoogle.sub);
    });

    it('keys accounts by provider and id: the same id at another provider is someone else', async () => {
      const auth = make();
      const a = await claims(
        auth.loginWithIdentity(google('42', 'a@example.com')),
      );
      const b = await claims(
        auth.loginWithIdentity(github('42', 'b@example.com')),
      );
      expect(b.sub).not.toBe(a.sub);
    });

    it('never links or creates on an email the provider has not verified', async () => {
      const auth = make();
      const owner = await signUp(auth, 'me@example.com');

      await expect(
        auth.loginWithIdentity(github('666', 'me@example.com', false)),
      ).rejects.toThrow(UnauthorizedException);
      await expect(
        auth.loginWithIdentity(github('777', 'new@example.com', false)),
      ).rejects.toThrow(UnauthorizedException);
      expect(users.links.size).toBe(0);
      expect((await users.findByEmail('me@example.com'))?.id).toBe(owner.sub);
    });

    it('keeps the first name a provider gave and puts it in the token', async () => {
      const auth = make();
      const first = await claims(
        auth.loginWithIdentity(google('g-1', 'me@example.com', 'Ann Smith')),
      );
      expect(first.name).toBe('Ann Smith');

      // Another provider, another name (a GitHub login): the first one stays.
      const byGithub = await claims(
        auth.loginWithIdentity({
          ...github('12345', 'me@example.com'),
          name: 'ann',
        }),
      );
      expect(byGithub.name).toBe('Ann Smith');
      expect((await users.findById(first.sub))?.name).toBe('Ann Smith');
    });

    it('fills in a name on a later sign-in of an account that had none', async () => {
      const auth = make();
      const byPassword = await signUp(auth, 'me@example.com');
      expect(byPassword.name).toBeUndefined();

      const byGithub = await claims(
        auth.loginWithIdentity({
          ...github('12345', 'me@example.com'),
          name: 'ann',
        }),
      );
      expect(byGithub.name).toBe('ann');
      // The account is linked now; the next sign-in through it keeps the name.
      const again = await claims(
        auth.loginWithIdentity(github('12345', 'me@example.com')),
      );
      expect(again.name).toBe('ann');
    });

    it('still signs in a linked provider account whose email is no longer verified there', async () => {
      const auth = make();
      const first = await claims(
        auth.loginWithIdentity(github('12345', 'me@example.com')),
      );
      const again = await claims(
        auth.loginWithIdentity(github('12345', 'changed@example.com', false)),
      );
      expect(again.sub).toBe(first.sub);
    });
  });

  describe('refresh', () => {
    it('gives a signed-in device a new access token with the account as it is now', async () => {
      const auth = make();
      await signUp(auth, 'erin@test.local');
      const { refreshToken } = await auth.login('erin@test.local', PW);
      const { id } = (await users.findByEmail('erin@test.local'))!;
      await auth.setLocale(id, 'uk');
      await auth.setTimeZone(id, 'Asia/Makassar');

      const refreshed = await auth.refresh(refreshToken!);

      expect(await claims(Promise.resolve(refreshed))).toMatchObject({
        sub: id,
        locale: 'uk',
        tz: 'Asia/Makassar',
      });
      expect(refreshed.refreshToken).not.toBe(refreshToken);
    });

    it('refuses an ended session or a forged token', async () => {
      const auth = make();
      await signUp(auth, 'erin@test.local');
      const { refreshToken } = await auth.login('erin@test.local', PW);

      await auth.logout(refreshToken!);

      await expect(auth.refresh(refreshToken!)).rejects.toThrow(
        UnauthorizedException,
      );
      await expect(auth.refresh('forged')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('starts no session for the demo', async () => {
      expect((await make().loginDemo()).refreshToken).toBeUndefined();
    });
  });

  describe('demo', () => {
    it('signs in without a password and marks the token as demo', async () => {
      await expect(claims(make().loginDemo())).resolves.toMatchObject({
        sub: DEMO_USER_ID,
        demo: true,
      });
    });

    it('fails clearly when the demo was not seeded', async () => {
      users = new InMemoryUsersRepository();
      await expect(make().loginDemo()).rejects.toThrow(NotFoundException);
    });
  });

  it('describes what the sign-in page should show', () => {
    expect(make().config()).toEqual({ registration: 'open' });
    expect(make({ registration: 'closed' }).config()).toEqual({
      registration: 'closed',
    });
  });

  describe('deleteAccount', () => {
    it('needs the password of a password account, then the account is gone', async () => {
      const auth = make();
      const { sub } = await signUp(auth, 'me@example.com');

      await expect(
        auth.deleteAccount(sub, { password: 'wrong one' }),
      ).rejects.toMatchObject({ response: { code: 'wrong-confirmation' } });
      expect(await users.findById(sub)).not.toBeNull();

      await auth.deleteAccount(sub, { password: PW });
      expect(await users.findById(sub)).toBeNull();
      await expect(auth.login('me@example.com', PW)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('needs the email typed for a provider-only account, and unlinks the provider', async () => {
      const auth = make();
      const { sub } = await claims(
        auth.loginWithIdentity(google('g-1', 'me@example.com')),
      );

      await expect(
        auth.deleteAccount(sub, { email: 'other@example.com' }),
      ).rejects.toThrow(ForbiddenException);
      await auth.deleteAccount(sub, { email: ' Me@Example.com ' });

      expect(await users.findById(sub)).toBeNull();
      expect(users.links.size).toBe(0);
    });

    it('tells the account page which proof to ask for', async () => {
      const auth = make();
      const { sub } = await signUp(auth, 'me@example.com');
      expect(await auth.account(sub)).toEqual({
        email: 'me@example.com',
        hasPassword: true,
        hasProvider: false,
      });
    });

    it('takes the email instead of the password once a provider is linked', async () => {
      const auth = make();
      const { sub } = await signUp(auth, 'me@example.com');
      // A password account without a provider: the email is not enough.
      await expect(
        auth.deleteAccount(sub, { email: 'me@example.com' }),
      ).rejects.toThrow(ForbiddenException);

      await auth.loginWithIdentity(google('g-1', 'me@example.com'));
      expect(await auth.account(sub)).toMatchObject({
        hasPassword: true,
        hasProvider: true,
      });
      await expect(
        auth.deleteAccount(sub, {
          password: 'wrong one',
          email: 'other@example.com',
        }),
      ).rejects.toMatchObject({ response: { code: 'wrong-confirmation' } });
      await auth.deleteAccount(sub, {
        password: 'me@example.com',
        email: 'me@example.com',
      });
      expect(await users.findById(sub)).toBeNull();
    });

    it('refuses the demo', async () => {
      await expect(
        make().deleteAccount(demo.id, { email: demo.email }),
      ).rejects.toThrow(ForbiddenException);
      expect(await users.findById(demo.id)).not.toBeNull();
    });
  });
});
