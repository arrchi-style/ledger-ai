import { authOptionsFromEnv } from './auth.options';

describe('authOptionsFromEnv', () => {
  it('opens registration by default and turns every provider off without credentials', () => {
    expect(authOptionsFromEnv('jwt-secret', {})).toMatchObject({
      registration: 'open',
      google: null,
      github: null,
      linkedin: null,
    });
  });

  it('reads the emergency switch', () => {
    expect(
      authOptionsFromEnv('jwt-secret', { REGISTRATION: ' closed ' })
        .registration,
    ).toBe('closed');
  });

  it('turns Google on with both credentials, and refuses the client id alone (the old setup)', () => {
    expect(
      authOptionsFromEnv('s', {
        GOOGLE_CLIENT_ID: 'id.apps.googleusercontent.com',
        GOOGLE_CLIENT_SECRET: 'secret',
      }).google,
    ).toEqual({
      clientId: 'id.apps.googleusercontent.com',
      clientSecret: 'secret',
    });
    expect(() =>
      authOptionsFromEnv('s', {
        GOOGLE_CLIENT_ID: 'id.apps.googleusercontent.com',
      }),
    ).toThrow(/GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together/);
  });

  it('refuses an unknown registration mode', () => {
    expect(() =>
      authOptionsFromEnv('jwt-secret', { REGISTRATION: 'invite-only' }),
    ).toThrow(/REGISTRATION must be open or closed/);
  });

  it('derives a link-signing key that differs from the JWT secret and follows it', () => {
    const a = authOptionsFromEnv('secret-a', {}).emailTokenSecret;
    expect(a).not.toBe('secret-a');
    expect(authOptionsFromEnv('secret-a', {}).emailTokenSecret).toBe(a);
    expect(authOptionsFromEnv('secret-b', {}).emailTokenSecret).not.toBe(a);
  });

  it('turns GitHub on with both credentials and refuses half of them', () => {
    expect(authOptionsFromEnv('s', {}).github).toBeNull();
    expect(
      authOptionsFromEnv('s', {
        GITHUB_CLIENT_ID: 'id',
        GITHUB_CLIENT_SECRET: 'secret',
      }).github,
    ).toEqual({ clientId: 'id', clientSecret: 'secret' });
    expect(() => authOptionsFromEnv('s', { GITHUB_CLIENT_ID: 'id' })).toThrow(
      /GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET must be set together/,
    );
  });

  it('turns LinkedIn on with both credentials and refuses half of them', () => {
    expect(
      authOptionsFromEnv('s', {
        LINKEDIN_CLIENT_ID: 'id',
        LINKEDIN_CLIENT_SECRET: 'secret',
      }).linkedin,
    ).toEqual({ clientId: 'id', clientSecret: 'secret' });
    expect(() =>
      authOptionsFromEnv('s', { LINKEDIN_CLIENT_SECRET: 'secret' }),
    ).toThrow(
      /LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET must be set together/,
    );
  });
});
