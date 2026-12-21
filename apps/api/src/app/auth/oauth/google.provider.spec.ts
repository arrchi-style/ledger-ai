import { GoogleProvider } from './google.provider';
import { OAuthError } from './oauth-provider';

const CALLBACK = 'http://localhost:4200/api/auth/google/callback';

function fakeGoogle(answers: {
  token?: object;
  userinfo?: object;
  status?: number;
}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const http = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const body = url.endsWith('/token')
      ? (answers.token ?? { access_token: 'ya29.token', id_token: 'x' })
      : (answers.userinfo ?? {
          sub: '1098765',
          email: 'me@gmail.com',
          email_verified: true,
          name: '  Ann   Smith ',
        });
    return new Response(JSON.stringify(body), {
      status: answers.status ?? 200,
    });
  }) as typeof fetch;
  return { http, calls };
}

describe('GoogleProvider', () => {
  it('sends the browser to Google with the OpenID scopes and an account picker', () => {
    const url = new URL(
      new GoogleProvider(
        'id.apps.googleusercontent.com',
        'secret',
      ).authorizeUrl('st4te', CALLBACK),
    );
    expect(url.origin + url.pathname).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth',
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'id.apps.googleusercontent.com',
      redirect_uri: CALLBACK,
      scope: 'openid email profile',
      state: 'st4te',
      prompt: 'select_account',
    });
  });

  it('trades the code on the server and reads userinfo', async () => {
    const { http, calls } = fakeGoogle({});
    await expect(
      new GoogleProvider('client', 'secret', http).identity('code-1', CALLBACK),
    ).resolves.toEqual({
      provider: 'google',
      subject: '1098765',
      email: 'me@gmail.com',
      emailVerified: true,
      name: 'Ann Smith', // whitespace tidied
    });
    expect(calls[0].url).toBe('https://oauth2.googleapis.com/token');
    expect(
      Object.fromEntries(new URLSearchParams(calls[0].init.body as string)),
    ).toEqual({
      grant_type: 'authorization_code',
      code: 'code-1',
      redirect_uri: CALLBACK,
      client_id: 'client',
      client_secret: 'secret',
    });
    expect(calls[1].url).toBe(
      'https://openidconnect.googleapis.com/v1/userinfo',
    );
    expect(
      (calls[1].init.headers as Record<string, string>)['Authorization'],
    ).toBe('Bearer ya29.token');
  });

  it('counts only an explicitly verified email', async () => {
    const { http } = fakeGoogle({
      userinfo: { sub: 's', email: 'me@example.com', email_verified: false },
    });
    await expect(
      new GoogleProvider('c', 's', http).identity('x', CALLBACK),
    ).resolves.toMatchObject({ emailVerified: false });
  });

  it('fails on a refused code, a missing token or userinfo without sub', async () => {
    for (const answers of [
      { status: 400, token: { error: 'invalid_grant' } },
      { token: {} },
      { userinfo: { email: 'me@gmail.com', email_verified: true } },
    ]) {
      const { http } = fakeGoogle(answers);
      await expect(
        new GoogleProvider('c', 's', http).identity('x', CALLBACK),
      ).rejects.toThrow(OAuthError);
    }
  });
});
