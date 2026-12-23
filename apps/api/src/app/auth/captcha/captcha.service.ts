import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CAPTCHA_OPTIONS, type CaptchaOptions } from './captcha.options';

export const SITEVERIFY_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Codes the web app turns into its own text. */
export type CaptchaErrorCode = 'captcha-failed' | 'captcha-unavailable';

/** Injected so tests answer for Cloudflare. */
export const CAPTCHA_FETCH = Symbol('CAPTCHA_FETCH');

interface SiteverifyResponse {
  success: boolean;
  'error-codes'?: string[];
}

/**
 * Checks a Cloudflare Turnstile token on the server: the widget alone proves nothing, a bot can
 * post to the API directly. A token is single-use and valid for 5 minutes.
 */
@Injectable()
export class CaptchaService {
  private readonly logger = new Logger(CaptchaService.name);

  constructor(
    @Inject(CAPTCHA_OPTIONS) private readonly options: CaptchaOptions | null,
    @Inject(CAPTCHA_FETCH) private readonly fetchFn: typeof fetch,
  ) {}

  /** For GET /auth/config; null when this deploy has no CAPTCHA. */
  get siteKey(): string | null {
    return this.options?.siteKey ?? null;
  }

  /** Throws 400 on a missing or rejected token, 503 when Cloudflare cannot be asked. */
  async verify(token: string | undefined, ip: string | undefined) {
    if (!this.options) return;
    if (!token) throw failed();

    const form = new URLSearchParams({
      secret: this.options.secretKey,
      response: token,
    });
    if (ip) form.set('remoteip', ip);

    let result: SiteverifyResponse;
    try {
      const res = await this.fetchFn(SITEVERIFY_URL, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) throw new Error(`siteverify answered ${res.status}`);
      result = (await res.json()) as SiteverifyResponse;
    } catch (e) {
      // Fail closed: an unchecked sign-up is what the CAPTCHA is there to stop.
      this.logger.warn(`Turnstile siteverify failed: ${String(e)}`);
      throw new ServiceUnavailableException({
        statusCode: 503,
        code: 'captcha-unavailable' satisfies CaptchaErrorCode,
        message: 'Could not check the CAPTCHA. Please try again.',
      });
    }
    if (!result.success) {
      // Only Cloudflare's codes (e.g. timeout-or-duplicate), never the token or the email.
      this.logger.log(
        `Turnstile rejected a token: ${(result['error-codes'] ?? []).join(',')}`,
      );
      throw failed();
    }
  }
}

const failed = () =>
  new BadRequestException({
    statusCode: 400,
    code: 'captcha-failed' satisfies CaptchaErrorCode,
    message: 'The CAPTCHA check failed. Please try again.',
  });
