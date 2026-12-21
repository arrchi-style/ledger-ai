import { GithubProvider } from './github.provider';
import { OAuthError } from './oauth-provider';

const CALLBACK = 'http://localhost:4200/api/auth/github/callback';

/** Answers GitHub's three endpoints from a table and records what was asked. */
function fakeGithub(answers: {
  token?: object;
  user?: object;
  emails?: object;
  status?: number;
}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const http = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const body = url.endsWith('/access_token')
      ? (answers.token ?? { access_token: 'gho_token' })
      : url.endsWith('/user/emails')
        ? (answers.emails ?? [])
        : (answers.user ?? { id: 12345 });
    return new Response(JSON.stringify(body), {
      status: answers.status ?? 200,
    });
  }) as typeof fetch;
  return { http, calls };
}

describe('GithubProvider', () => {
  it('sends the browser to GitHub with the client id, callback, scopes and state', () => {
    const url = new URL(
      new GithubProvider('client-1', 'secret').authorizeUrl('st4te', CALLBACK),
    );
    expect(url.origin + url.pathname).toBe(
      'https://github.com/login/oauth/authorize',
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'client-1',
      redirect_uri: CALLBACK,
      scope: 'read:user user:email',
      state: 'st4te',
    });
  });

  it('trades the code for the numeric id and the primary verified email', async () => {
    const { http, calls } = fakeGithub({
      emails: [
        { email: 'old@example.com', primary: false, verified: true },
        { email: 'Me@Example.com', primary: true, verified: true },
      ],
    });
    const identity = await new GithubProvider(
      'client-1',
      'secret',
      http,
    ).identity('code-1', CALLBACK);

    expect(identity).toEqual({
      provider: 'github',
      subject: '12345',
      email: 'Me@Example.com',
      emailVerified: true,
    });
    expect(JSON.parse(calls[0].init.body as string)).toEqual({
      client_id: 'client-1',
      client_secret: 'secret',
      code: 'code-1',
      redirect_uri: CALLBACK,
    });
    const headers = calls[1].init.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer gho_token');
    expect(headers['User-Agent']).toBe('ledger-ai'); // GitHub refuses requests without one
  });

  it('falls back to another verified email, and reports an unverified one as such', async () => {
    const someVerified = fakeGithub({
      emails: [
        { email: 'primary@example.com', primary: true, verified: false },
        { email: 'work@example.com', primary: false, verified: true },
      ],
    });
    await expect(
      new GithubProvider('c', 's', someVerified.http).identity('x', CALLBACK),
    ).resolves.toMatchObject({
      email: 'work@example.com',
      emailVerified: true,
    });

    const noneVerified = fakeGithub({
      emails: [
        { email: 'primary@example.com', primary: true, verified: false },
      ],
    });
    await expect(
      new GithubProvider('c', 's', noneVerified.http).identity('x', CALLBACK),
    ).resolves.toMatchObject({ emailVerified: false });
  });

  it('takes the profile name, else the login', async () => {
    const named = fakeGithub({
      user: { id: 1, name: 'Ann Smith', login: 'ann' },
    });
    await expect(
      new GithubProvider('c', 's', named.http).identity('x', CALLBACK),
    ).resolves.toMatchObject({ name: 'Ann Smith' });

    const loginOnly = fakeGithub({ user: { id: 1, name: null, login: 'ann' } });
    await expect(
      new GithubProvider('c', 's', loginOnly.http).identity('x', CALLBACK),
    ).resolves.toMatchObject({ name: 'ann' });
  });

  it('fails on a used code, an HTTP error or an odd answer', async () => {
    const cases = [
      fakeGithub({ token: { error: 'bad_verification_code' } }),
      fakeGithub({ status: 502 }),
      fakeGithub({ user: { login: 'no-id' } }),
    ];
    for (const { http } of cases)
      await expect(
        new GithubProvider('c', 's', http).identity('x', CALLBACK),
      ).rejects.toThrow(OAuthError);
  });
});
