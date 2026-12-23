import {
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Logger,
  NotFoundException,
  Param,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { RateLimit } from '../../rate-limit/rate-limit.guard';
import { isLocale, type Locale } from '@ledger-ai/shared/models';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { EMAIL_OPTIONS, type EmailOptions } from '../../email/email.options';
import { GLOBAL_PREFIX } from '../../../configure-app';
import { AuthService } from '../auth.service';
import { readCookie, REFRESH_COOKIE, refreshCookieOptions } from '../cookies';
import { Public } from '../public.decorator';
import { appLink } from '../verification-mail';
import { OAuthProviders } from './oauth-providers';

/** Holds the state (and the page's language) between the redirect out and the callback. */
export const STATE_COOKIE = 'la_oauth_state';
const STATE_TTL_SECONDS = 600;
const authLimit = (name: string) =>
  RateLimit({ name, limit: 10, windowMs: 60_000, by: 'ip' });

/** What the web app's callback page is told when the sign-in did not work. */
export type OAuthErrorCode =
  'cancelled' | 'state' | 'email-not-verified' | 'forbidden' | 'failed';

/**
 * Browser redirects, not JSON: GET /api/auth/:provider/start → the provider → GET .../callback
 * → the web app at /login/callback with `#token=…` (or `#error=…`). The fragment never reaches
 * a server or a log. The state in an httpOnly cookie, compared on return, stops a forged
 * callback from signing a visitor into someone else's account (login CSRF).
 */
@ApiExcludeController()
@Controller('auth')
export class OAuthController {
  private readonly logger = new Logger(OAuthController.name);

  constructor(
    private readonly auth: AuthService,
    private readonly providers: OAuthProviders,
    @Inject(EMAIL_OPTIONS) private readonly options: EmailOptions,
  ) {}

  @Public()
  @Get(':provider/start')
  @authLimit('oauth-start')
  start(
    @Param('provider') name: string,
    @Query('locale') localeParam: string | undefined,
    @Res() res: Response,
  ): void {
    const provider = this.providers.get(name);
    if (!provider) throw new NotFoundException('Unknown sign-in provider');
    const locale: Locale = isLocale(localeParam) ? localeParam : 'en';
    const state = randomBytes(32).toString('base64url');

    res.cookie(STATE_COOKIE, `${state}.${locale}`, {
      ...this.cookieOptions(),
      maxAge: STATE_TTL_SECONDS * 1000,
    });
    res.redirect(302, provider.authorizeUrl(state, this.callbackUrl(name)));
  }

  @Public()
  @Get(':provider/callback')
  @authLimit('oauth-callback')
  async callback(
    @Param('provider') name: string,
    @Query() query: Record<string, string | undefined>,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const provider = this.providers.get(name);
    if (!provider) throw new NotFoundException('Unknown sign-in provider');
    const [savedState, savedLocale] = (
      readCookie(req.headers.cookie, STATE_COOKIE) ?? ''
    ).split('.');
    const locale: Locale = isLocale(savedLocale) ? savedLocale : 'en';
    res.clearCookie(STATE_COOKIE, this.cookieOptions()); // one use

    const back = (fragment: string) =>
      res.redirect(
        302,
        `${appLink(this.options.appUrl, locale, '/login/callback')}#${fragment}`,
      );
    const fail = (code: OAuthErrorCode) => back(`error=${code}`);

    // The person pressed "Cancel" on the provider's page.
    if (query['error']) return fail('cancelled');
    if (!query['code'] || !sameState(savedState, query['state']))
      return fail('state');

    try {
      const identity = await provider.identity(
        query['code'],
        this.callbackUrl(name),
      );
      const { accessToken, refreshToken } =
        await this.auth.loginWithIdentity(identity);
      if (refreshToken)
        res.cookie(
          REFRESH_COOKIE,
          refreshToken,
          refreshCookieOptions(this.options.appUrl),
        );
      return back(`token=${accessToken}`);
    } catch (e) {
      if (e instanceof UnauthorizedException) return fail('email-not-verified');
      if (e instanceof ForbiddenException) return fail('forbidden');
      this.logger.error(`${name} sign-in failed: ${String(e)}`);
      return fail('failed');
    }
  }

  /** Registered with the provider as the callback URL: must match exactly. */
  private callbackUrl(provider: string): string {
    return `${this.options.appUrl}/${GLOBAL_PREFIX}/auth/${provider}/callback`;
  }

  private cookieOptions() {
    return {
      httpOnly: true,
      // Lax: sent on the provider's top-level redirect back to us, not on cross-site requests.
      sameSite: 'lax' as const,
      secure: this.options.appUrl.startsWith('https://'),
      path: `/${GLOBAL_PREFIX}/auth`,
    };
  }
}

/** Constant-time, and an empty saved state never matches. */
function sameState(
  saved: string | undefined,
  got: string | undefined,
): boolean {
  if (!saved || !got) return false;
  const a = Buffer.from(saved);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}
