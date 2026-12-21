import { LinkedinProvider } from './linkedin.provider';
import { OAuthError } from './oauth-provider';

const CALLBACK = 'http://localhost:4200/api/auth/linkedin/callback';

function fakeLinkedin(answers: {
  token?: object;
  userinfo?: object;
  status?: number;
}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const http = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const body = url.endsWith('/accessToken')
      ? (answers.token ?? { access_token: 'li-token', id_token: 'x' })
      : (answers.userinfo ?? {
          sub: 'li-sub-1',
          email: 'me@example.com',
          email_verified: true,
          name: 'Me',
        });
    return new Response(JSON.stringify(body), {
      status: answers.status ?? 200,
    });
  }) as typeof fetch;
  return { http, calls };
}

describe('LinkedinProvider', () => {
  it('sends the browser to LinkedIn for a code with the OpenID scopes', () => {
    const url = new URL(
      new LinkedinProvider('client-1', 'secret').authorizeUrl(
        'st4te',
        CALLBACK,
      ),
    );
    expect(url.origin + url.pathname).toBe(
      'https://www.linkedin.com/oauth/v2/authorization',
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'client-1',
      redirect_uri: CALLBACK,
      scope: 'openid profile email',
      state: 'st4te',
    });
  });

  it('trades the code (form-encoded, with the secret) and reads userinfo', async () => {
    const { http, calls } = fakeLinkedin({});
    const identity = await new LinkedinProvider(
      'client-1',
      'secret',
      http,
    ).identity('code-1', CALLBACK);

    expect(identity).toEqual({
      provider: 'linkedin',
      subject: 'li-sub-1',
      email: 'me@example.com',
      emailVerified: true,
      name: 'Me',
    });
    const [tokenCall, userCall] = calls;
    expect(tokenCall.url).toBe('https://www.linkedin.com/oauth/v2/accessToken');
    expect(
      Object.fromEntries(new URLSearchParams(tokenCall.init.body as string)),
    ).toEqual({
      grant_type: 'authorization_code',
      code: 'code-1',
      redirect_uri: CALLBACK,
      client_id: 'client-1',
      client_secret: 'secret',
    });
    expect(userCall.url).toBe('https://api.linkedin.com/v2/userinfo');
    expect(
      (userCall.init.headers as Record<string, string>)['Authorization'],
    ).toBe('Bearer li-token');
  });

  it.each([
    ['false', { sub: 's', email: 'me@example.com', email_verified: false }],
    ['missing', { sub: 's', email: 'me@example.com' }],
    ['no email at all', { sub: 's', email_verified: true }],
  ])(
    'treats an email as unverified when the claim is %s',
    async (_, userinfo) => {
      const { http } = fakeLinkedin({ userinfo });
      await expect(
        new LinkedinProvider('c', 's', http).identity('x', CALLBACK),
      ).resolves.toMatchObject({ emailVerified: false });
    },
  );

  it('fails on a refused code, an HTTP error or userinfo without sub', async () => {
    for (const answers of [
      { status: 400, token: { error: 'invalid_request' } },
      { token: {} },
      { userinfo: { email: 'me@example.com', email_verified: true } },
    ]) {
      const { http } = fakeLinkedin(answers);
      await expect(
        new LinkedinProvider('c', 's', http).identity('x', CALLBACK),
      ).rejects.toThrow(OAuthError);
    }
  });
});
