import { captchaOptionsFromEnv } from './captcha.options';

describe('captchaOptionsFromEnv', () => {
  it('is off without keys outside production', () => {
    expect(captchaOptionsFromEnv({})).toBeNull();
    expect(captchaOptionsFromEnv({ NODE_ENV: 'test' })).toBeNull();
  });

  it('reads both keys', () => {
    expect(
      captchaOptionsFromEnv({
        TURNSTILE_SITE_KEY: ' 0x4AAA ',
        TURNSTILE_SECRET_KEY: '0x4BBB',
      }),
    ).toEqual({ siteKey: '0x4AAA', secretKey: '0x4BBB' });
  });

  it('refuses one key without the other', () => {
    expect(() => captchaOptionsFromEnv({ TURNSTILE_SITE_KEY: 'k' })).toThrow(
      /must be set together/,
    );
    expect(() => captchaOptionsFromEnv({ TURNSTILE_SECRET_KEY: 's' })).toThrow(
      /must be set together/,
    );
  });

  it('refuses to start in production without keys: sign-up is open to anyone', () => {
    expect(() => captchaOptionsFromEnv({ NODE_ENV: 'production' })).toThrow(
      /must be set in production/,
    );
  });
});
