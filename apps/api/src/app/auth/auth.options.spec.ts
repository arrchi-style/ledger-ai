import { authOptionsFromEnv } from './auth.options';

describe('authOptionsFromEnv', () => {
  it('opens registration by default and turns Google off without a client id', () => {
    expect(authOptionsFromEnv('jwt-secret', {})).toMatchObject({
      registration: 'open',
      googleClientId: null,
    });
  });

  it('reads the emergency switch and the Google client id', () => {
    expect(
      authOptionsFromEnv('jwt-secret', {
        REGISTRATION: ' closed ',
        GOOGLE_CLIENT_ID: 'id.apps.googleusercontent.com',
      }),
    ).toMatchObject({
      registration: 'closed',
      googleClientId: 'id.apps.googleusercontent.com',
    });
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
});
