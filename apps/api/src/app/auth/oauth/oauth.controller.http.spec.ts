import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../../../configure-app';
import { EmailSender } from '../../email/email-sender';
import { EMAIL_OPTIONS } from '../../email/email.options';
import { InMemoryUsersRepository } from '../../users/in-memory-users.repository';
import { InMemorySessionsRepository } from '../sessions/in-memory-sessions.repository';
import { SessionsRepository } from '../sessions/sessions.repository';
import { UsersRepository } from '../../users/users.repository';
import { AUTH_OPTIONS, type AuthOptions } from '../auth.options';
import { AuthModule } from '../auth.module';
import type { ProviderIdentity } from '../auth.service';
import { OAuthCodeProvider, OAuthError } from './oauth-provider';
import { OAuthProviders } from './oauth-providers';
import { STATE_COOKIE } from './oauth.controller';
import {
  InMemoryRateLimitStore,
  RateLimitStore,
} from '../../rate-limit/rate-limit.store';

const APP_URL = 'https://ledger.example';

/** GitHub stand-in: the code is the email to return; "unverified:" and "boom" for failures. */
class FakeGithub extends OAuthCodeProvider {
  readonly name = 'github' as const;
  authorizeUrl(state: string, redirectUri: string) {
    return `https://github.test/authorize?state=${state}&redirect_uri=${encodeURIComponent(redirectUri)}`;
  }
  async identity(code: string): Promise<ProviderIdentity> {
    if (code === 'boom') throw new OAuthError('GitHub is down');
    const unverified = code.startsWith('unverified:');
    const email = code.replace('unverified:', '');
    return {
      provider: 'github',
      subject: `id-${email}`,
      email,
      emailVerified: !unverified,
    };
  }
}

describe('OAuth redirects (HTTP)', () => {
  let app: INestApplication;
  let users: InMemoryUsersRepository;

  async function boot(options: Partial<AuthOptions> = {}) {
    users = new InMemoryUsersRepository();
    const moduleRef = await Test.createTestingModule({ imports: [AuthModule] })
      .overrideProvider(RateLimitStore)
      .useValue(new InMemoryRateLimitStore())
      .overrideProvider(UsersRepository)
      .useValue(users)
      .overrideProvider(SessionsRepository)
      .useValue(new InMemorySessionsRepository())
      .overrideProvider(EmailSender)
      .useValue({ send: async () => undefined })
      .overrideProvider(EMAIL_OPTIONS)
      .useValue({
        provider: 'console',
        resendApiKey: null,
        from: null,
        appUrl: APP_URL,
      })
      .overrideProvider(AUTH_OPTIONS)
      .useValue({
        registration: 'open',
        google: null,
        emailTokenSecret: 'email-secret',
        github: null,
        linkedin: null,
        ...options,
      })
      .overrideProvider(OAuthProviders)
      .useValue(new OAuthProviders([new FakeGithub()]))
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  }

  afterEach(() => app.close());

  const http = () => request(app.getHttpServer());

  /** The redirect out: the cookie it set and the state it sent to the provider. */
  async function start(locale = 'uk') {
    const res = await http()
      .get(`/api/auth/github/start?locale=${locale}`)
      .expect(302);
    const location = new URL(res.headers['location']);
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0];
    return {
      location,
      cookie,
      state: location.searchParams.get('state') ?? '',
    };
  }
  const callback = (query: string, cookie?: string) => {
    const req = http().get(`/api/auth/github/callback?${query}`);
    return (cookie ? req.set('Cookie', cookie.split(';')[0]) : req).expect(302);
  };
  const fragment = (res: request.Response) =>
    new URL(res.headers['location']).hash.slice(1);

  it('lists GitHub among the sign-in options', async () => {
    await boot();
    const { body } = await http().get('/api/auth/config').expect(200);
    expect(body.oauthProviders).toEqual(['github']);
  });

  it('goes to the provider with a fresh state in an httpOnly, Lax, Secure cookie', async () => {
    await boot();
    const { location, cookie, state } = await start();

    expect(location.searchParams.get('redirect_uri')).toBe(
      `${APP_URL}/api/auth/github/callback`,
    );
    expect(state).toMatch(/^[\w-]{43}$/);
    expect(cookie).toContain(`${STATE_COOKIE}=${state}.uk`);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/Path=\/api\/auth/);
    expect((await start()).state).not.toBe(state);
  });

  it('comes back to the web app in the language it left from, signed in', async () => {
    await boot();
    const { cookie, state } = await start('uk');
    const res = await callback(`code=me@example.com&state=${state}`, cookie);

    const location = new URL(res.headers['location']);
    expect(location.origin + location.pathname).toBe(
      `${APP_URL}/uk/login/callback`,
    );
    const token = new URLSearchParams(fragment(res)).get('token') ?? '';
    const claims = new JwtService().decode<{ email: string }>(token);
    expect(claims.email).toBe('me@example.com');
    expect(users.links.get('github:id-me@example.com')).toBeDefined();
    // The state is used up.
    expect(String(res.headers['set-cookie'])).toMatch(
      new RegExp(`${STATE_COOKIE}=;`),
    );
  });

  it('refuses a callback whose state does not match the cookie (login CSRF)', async () => {
    await boot();
    const { cookie } = await start();
    for (const res of [
      await callback('code=me@example.com&state=forged', cookie),
      await callback('code=me@example.com&state=anything'), // no cookie at all
    ])
      expect(fragment(res)).toBe('error=state');
    expect(users.links.size).toBe(0);
  });

  it.each([
    [
      'the person cancelled at the provider',
      'error=access_denied',
      'cancelled',
    ],
    [
      'the email is not verified there',
      'code=unverified:me@example.com',
      'email-not-verified',
    ],
    ['the provider failed', 'code=boom', 'failed'],
  ])('reports when %s', async (_, query, code) => {
    await boot();
    const { cookie, state } = await start('en');
    const res = await callback(`${query}&state=${state}`, cookie);
    expect(new URL(res.headers['location']).pathname).toBe('/login/callback');
    expect(fragment(res)).toBe(`error=${code}`);
  });

  it('creates no account when registration is closed', async () => {
    await boot({ registration: 'closed' });
    const { cookie, state } = await start();
    const res = await callback(`code=new@example.com&state=${state}`, cookie);
    expect(fragment(res)).toBe('error=forbidden');
  });

  it('answers 404 for a provider that is not configured', async () => {
    await boot();
    await http().get('/api/auth/linkedin/start').expect(404);
    await http().get('/api/auth/myspace/callback?code=x&state=y').expect(404);
  });
});
