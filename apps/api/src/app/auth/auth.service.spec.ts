import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InMemoryUsersRepository } from '../users/in-memory-users.repository';
import { DEMO_USER_ID, type User } from '../users/user';
import type { AuthOptions } from './auth.options';
import { AuthService } from './auth.service';
import type {
  GoogleIdentity,
  GoogleTokenVerifier,
} from './google-token-verifier';
import type { JwtPayload } from './jwt-auth.guard';

const jwt = new JwtService({ secret: 'test-secret' });
const demo: User = {
  id: DEMO_USER_ID,
  email: 'demo@ledger.local',
  passwordHash: null,
  googleSub: null,
  isDemo: true,
};

/** Google stand-in: the "token" is just the identity to return. */
const fakeGoogle: GoogleTokenVerifier = {
  verify: async (token: string): Promise<GoogleIdentity> => JSON.parse(token),
};
const googleToken = (sub: string, email: string) =>
  JSON.stringify({ sub, email });

describe('AuthService', () => {
  let users: InMemoryUsersRepository;

  const make = (options: Partial<AuthOptions> = {}) =>
    new AuthService(jwt, users, fakeGoogle, {
      allowedEmails: ['me@example.com'],
      googleClientId: 'client-id',
      ...options,
    });
  const claims = async (p: Promise<{ accessToken: string }>) =>
    jwt.verifyAsync<JwtPayload>((await p).accessToken);

  beforeEach(() => {
    users = new InMemoryUsersRepository([demo]);
  });

  describe('register + login', () => {
    it('registers an invited email (any case) and signs in with the password', async () => {
      const auth = make();
      const registered = await claims(
        auth.register(' Me@Example.com ', 'long enough pw'),
      );
      expect(registered).toMatchObject({
        email: 'me@example.com',
        demo: false,
      });

      const signedIn = await claims(
        auth.login('ME@example.com', 'long enough pw'),
      );
      expect(signedIn.sub).toBe(registered.sub);
    });

    it('refuses sign-up for an email that is not invited', async () => {
      await expect(
        make().register('stranger@example.com', 'long enough pw'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('lets anyone sign up when the list is *', async () => {
      await expect(
        make({ allowedEmails: ['*'] }).register(
          'stranger@example.com',
          'long enough pw',
        ),
      ).resolves.toHaveProperty('accessToken');
    });

    it('refuses a second account for the same email', async () => {
      const auth = make();
      await auth.register('me@example.com', 'long enough pw');
      await expect(
        auth.register('me@example.com', 'another password'),
      ).rejects.toThrow(ConflictException);
    });

    it('gives the same answer for a wrong password, an unknown email and a passwordless account', async () => {
      const auth = make();
      await auth.register('me@example.com', 'long enough pw');
      for (const [email, password] of [
        ['me@example.com', 'wrong password'],
        ['nobody@example.com', 'long enough pw'],
        ['demo@ledger.local', ''],
      ]) {
        await expect(auth.login(email, password)).rejects.toThrow(
          new UnauthorizedException('Invalid credentials'),
        );
      }
    });
  });

  describe('Google', () => {
    it('creates an account for an invited Google user and finds it by sub next time', async () => {
      const auth = make();
      const first = await claims(
        auth.loginWithGoogle(googleToken('g-1', 'me@example.com')),
      );
      // Email changed on Google's side: still the same account, matched by sub.
      const again = await claims(
        auth.loginWithGoogle(googleToken('g-1', 'new@example.com')),
      );
      expect(again.sub).toBe(first.sub);
    });

    it('links Google to an existing password account with the same email', async () => {
      const auth = make();
      const byPassword = await claims(
        auth.register('me@example.com', 'long enough pw'),
      );
      const byGoogle = await claims(
        auth.loginWithGoogle(googleToken('g-1', 'Me@Example.com')),
      );
      expect(byGoogle.sub).toBe(byPassword.sub);
      // The password still works too.
      await expect(
        auth.login('me@example.com', 'long enough pw'),
      ).resolves.toBeTruthy();
    });

    it('refuses a Google user who is not invited', async () => {
      await expect(
        make().loginWithGoogle(googleToken('g-2', 'stranger@example.com')),
      ).rejects.toThrow(ForbiddenException);
    });

    it('never signs anyone into the demo account through Google', async () => {
      await expect(
        make({ allowedEmails: ['*'] }).loginWithGoogle(
          googleToken('g-3', 'demo@ledger.local'),
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('is off without a client id', async () => {
      await expect(
        make({ googleClientId: null }).loginWithGoogle(
          googleToken('g-1', 'me@example.com'),
        ),
      ).rejects.toThrow(NotFoundException);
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
    expect(make().config()).toEqual({
      googleClientId: 'client-id',
      registration: 'invite-only',
    });
    expect(
      make({ allowedEmails: ['*'], googleClientId: null }).config(),
    ).toEqual({
      googleClientId: null,
      registration: 'open',
    });
    expect(make({ allowedEmails: [] }).config().registration).toBe('closed');
  });
});
