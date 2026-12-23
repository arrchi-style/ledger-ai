import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CaptchaService, SITEVERIFY_URL } from './captcha.service';

const keys = { siteKey: 'site-key', secretKey: 'secret-key' };

/** A stand-in for Cloudflare that records what it was sent. */
function cloudflare(answer: () => Promise<Response>) {
  const calls: { url: string; body: URLSearchParams }[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body as URLSearchParams });
    return answer();
  }) as typeof fetch;
  return { calls, fetchFn };
}
const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as BadRequestException).getResponse();
  }
  throw new Error('expected a rejection');
};

describe('CaptchaService', () => {
  it('without keys lets every sign-up through and offers no site key', async () => {
    const { calls, fetchFn } = cloudflare(() => json({ success: true }));
    const captcha = new CaptchaService(null, fetchFn);
    expect(captcha.siteKey).toBeNull();
    await expect(captcha.verify(undefined, '1.2.3.4')).resolves.toBeUndefined();
    expect(calls).toHaveLength(0);
  });

  it('sends the secret, the token and the client IP to siteverify', async () => {
    const { calls, fetchFn } = cloudflare(() => json({ success: true }));
    const captcha = new CaptchaService(keys, fetchFn);
    expect(captcha.siteKey).toBe('site-key');
    await captcha.verify('tok', '1.2.3.4');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(SITEVERIFY_URL);
    expect(Object.fromEntries(calls[0].body)).toEqual({
      secret: 'secret-key',
      response: 'tok',
      remoteip: '1.2.3.4',
    });
  });

  it('refuses a missing token without asking Cloudflare', async () => {
    const { calls, fetchFn } = cloudflare(() => json({ success: true }));
    const p = new CaptchaService(keys, fetchFn).verify(undefined, '1.2.3.4');
    await expect(p).rejects.toBeInstanceOf(BadRequestException);
    expect(calls).toHaveLength(0);
  });

  it('refuses a token Cloudflare rejects (expired, reused, forged)', async () => {
    const { fetchFn } = cloudflare(() =>
      json({ success: false, 'error-codes': ['timeout-or-duplicate'] }),
    );
    expect(
      await code(new CaptchaService(keys, fetchFn).verify('tok', undefined)),
    ).toMatchObject({ statusCode: 400, code: 'captcha-failed' });
  });

  it('fails closed with 503 when Cloudflare cannot be reached or errors', async () => {
    const down = cloudflare(() =>
      Promise.reject(new TypeError('fetch failed')),
    );
    await expect(
      new CaptchaService(keys, down.fetchFn).verify('tok', undefined),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    const broken = cloudflare(() => json({}, 500));
    expect(
      await code(
        new CaptchaService(keys, broken.fetchFn).verify('tok', undefined),
      ),
    ).toMatchObject({ statusCode: 503, code: 'captcha-unavailable' });
  });
});
