import { emailOptionsFromEnv } from './email.options';

const resend = {
  EMAIL_PROVIDER: 'resend',
  RESEND_API_KEY: 're_test',
  MAIL_FROM: 'onboarding@resend.dev',
};

describe('emailOptionsFromEnv', () => {
  it('defaults to the console and the local web app in development', () => {
    expect(emailOptionsFromEnv({})).toEqual({
      provider: 'console',
      resendApiKey: null,
      from: null,
      appUrl: 'http://localhost:4200',
    });
  });

  it('reads Resend settings and strips a trailing slash from APP_URL', () => {
    expect(
      emailOptionsFromEnv({ ...resend, APP_URL: 'https://ledger.example/' }),
    ).toEqual({
      provider: 'resend',
      resendApiKey: 're_test',
      from: 'onboarding@resend.dev',
      appUrl: 'https://ledger.example',
    });
  });

  it('refuses an unknown provider', () => {
    expect(() => emailOptionsFromEnv({ EMAIL_PROVIDER: 'smtp' })).toThrow(
      /EMAIL_PROVIDER must be one of: console, resend/,
    );
  });

  it.each(['RESEND_API_KEY', 'MAIL_FROM'])(
    'refuses Resend without %s',
    (name) => {
      expect(() => emailOptionsFromEnv({ ...resend, [name]: ' ' })).toThrow(
        /needs RESEND_API_KEY and MAIL_FROM/,
      );
    },
  );

  it('refuses an APP_URL that is not http(s)', () => {
    expect(() => emailOptionsFromEnv({ APP_URL: 'ledger.example' })).toThrow(
      /APP_URL must be an http\(s\) URL/,
    );
  });

  describe('in production', () => {
    const prod = { NODE_ENV: 'production', APP_URL: 'https://ledger.example' };

    it('refuses the console sender', () => {
      expect(() => emailOptionsFromEnv(prod)).toThrow(/console in production/);
    });

    it('needs APP_URL', () => {
      expect(() =>
        emailOptionsFromEnv({ ...resend, NODE_ENV: 'production' }),
      ).toThrow(/APP_URL must be set in production/);
    });

    it('accepts Resend with everything set', () => {
      expect(emailOptionsFromEnv({ ...prod, ...resend }).provider).toBe(
        'resend',
      );
    });
  });
});
