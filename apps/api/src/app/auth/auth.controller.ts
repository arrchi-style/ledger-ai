import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Patch,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { EMAIL_OPTIONS, type EmailOptions } from '../email/email.options';
import { AuthService, type Tokens } from './auth.service';
import { CaptchaService } from './captcha/captcha.service';
import {
  clearRefreshCookieOptions,
  readCookie,
  REFRESH_COOKIE,
  refreshCookieOptions,
} from './cookies';
import { CurrentUser } from './current-user.decorator';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ResendVerificationDto } from './dto/resend-verification.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { UpdateMeDto } from './dto/update-me.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import type { JwtPayload } from './jwt-auth.guard';
import { OAuthProviders } from './oauth/oauth-providers';
import { Public } from './public.decorator';
import { RateLimit } from '../rate-limit/rate-limit.guard';

/**
 * Sign-in endpoints are the brute-force target: 10 attempts per minute per IP on top of the
 * global limit, and scrypt makes each attempt cost ~300 ms of CPU anyway.
 */
// Counted in Postgres, so the limit holds across every function instance.
const authLimit = (name: string) =>
  RateLimit({ name, limit: 10, windowMs: 60_000, by: 'ip' });
/** Each app launch and each expired access token refreshes; a guess at 256 bits gets nowhere. */
const refreshLimit = RateLimit({
  name: 'refresh',
  limit: 30,
  windowMs: 60_000,
  by: 'ip',
});

/** The body the web app gets: the refresh token goes into the httpOnly cookie, never here. */
type AccessToken = { accessToken: string };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly providers: OAuthProviders,
    private readonly captcha: CaptchaService,
    @Inject(EMAIL_OPTIONS) private readonly options: EmailOptions,
  ) {}

  /** What the sign-in page should offer. Public, and nothing in it is secret. */
  @Public()
  @Get('config')
  config() {
    // The sign-in providers (Google, GitHub, LinkedIn) that have credentials on this deploy.
    // and the Turnstile site key when sign-up is behind a CAPTCHA.
    return {
      ...this.auth.config(),
      oauthProviders: this.providers.names(),
      captchaSiteKey: this.captcha.siteKey,
    };
  }

  /** 202: nothing is signed in yet, a confirmation mail is on its way. */
  @Public()
  @Post('register')
  @authLimit('register')
  @HttpCode(HttpStatus.ACCEPTED)
  async register(
    @Body() { email, password, locale, captchaToken }: RegisterDto,
    @Req() req: Request,
  ) {
    // Before any hashing or mail: a bot's request costs no scrypt and sends nothing.
    await this.captcha.verify(captchaToken, req.ip);
    await this.auth.register(email, password, locale);
    return { status: 'verification-sent' as const };
  }

  @Public()
  @Post('verify-email')
  @authLimit('verify-email')
  @HttpCode(HttpStatus.OK)
  async verifyEmail(
    @Body() { token }: VerifyEmailDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccessToken> {
    return this.signedIn(res, await this.auth.verifyEmail(token));
  }

  @Public()
  @Post('resend-verification')
  @authLimit('resend-verification')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resendVerification(@Body() { email, locale }: ResendVerificationDto) {
    await this.auth.resendVerification(email, locale);
  }

  /** 204 whether or not the email has an account: the mailbox owner learns, nobody else. */
  @Public()
  @Post('forgot-password')
  @authLimit('forgot-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  async forgotPassword(
    @Body() { email, locale, captchaToken }: ForgotPasswordDto,
    @Req() req: Request,
  ) {
    await this.captcha.verify(captchaToken, req.ip);
    await this.auth.requestPasswordReset(email, locale);
  }

  @Public()
  @Post('reset-password')
  @authLimit('reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(
    @Body() { token, password }: ResetPasswordDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccessToken> {
    return this.signedIn(res, await this.auth.resetPassword(token, password));
  }

  @Public()
  @Post('login')
  @authLimit('login')
  @HttpCode(HttpStatus.OK) // login creates no resource → 200, not 201
  async login(
    @Body() { email, password }: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccessToken> {
    return this.signedIn(res, await this.auth.login(email, password));
  }

  @Public()
  @Post('demo')
  @HttpCode(HttpStatus.OK)
  async demo(@Res({ passthrough: true }) res: Response): Promise<AccessToken> {
    return this.signedIn(res, await this.auth.loginDemo());
  }

  /**
   * A new access token for the refresh cookie: on app start (the token lives in memory only)
   * and when the API answers 401. A refused cookie is cleared, so the app stops trying.
   */
  @Public()
  @Post('refresh')
  @refreshLimit
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccessToken> {
    const token = readCookie(req.headers.cookie, REFRESH_COOKIE);
    try {
      if (!token) throw new UnauthorizedException();
      return this.signedIn(res, await this.auth.refresh(token));
    } catch (e) {
      res.clearCookie(
        REFRESH_COOKIE,
        clearRefreshCookieOptions(this.options.appUrl),
      );
      throw e;
    }
  }

  /** Public: the access token may have run out already, the cookie is what ends the session. */
  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const token = readCookie(req.headers.cookie, REFRESH_COOKIE);
    if (token) await this.auth.logout(token);
    res.clearCookie(
      REFRESH_COOKIE,
      clearRefreshCookieOptions(this.options.appUrl),
    );
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: JwtPayload) {
    return user;
  }

  /**
   * Saves the language or the time zone picked in the web app, so a sign-in on another device
   * uses them (the next token carries both). Not for the demo: the guard keeps it read-only.
   */
  @ApiBearerAuth()
  @Patch('me')
  @HttpCode(HttpStatus.NO_CONTENT)
  async updateMe(
    @CurrentUser() user: JwtPayload,
    @Body() { locale, timeZone }: UpdateMeDto,
  ): Promise<void> {
    if (locale) await this.auth.setLocale(user.sub, locale);
    if (timeZone) await this.auth.setTimeZone(user.sub, timeZone);
  }

  /** The account page: the email and whether the account has a password. */
  @ApiBearerAuth()
  @Get('account')
  account(@CurrentUser() user: JwtPayload) {
    return this.auth.account(user.sub);
  }

  /**
   * Deletes the account and everything in it, and signs this device out. POST-like body on a
   * DELETE: the proof (password or email) must not go into a URL or a log. The demo is refused
   * by the guard (read-only) and again in the service.
   */
  @ApiBearerAuth()
  @Delete('me')
  @authLimit('delete-account')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteMe(
    @CurrentUser() user: JwtPayload,
    @Body() confirm: DeleteAccountDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.deleteAccount(user.sub, confirm);
    res.clearCookie(
      REFRESH_COOKIE,
      clearRefreshCookieOptions(this.options.appUrl),
    );
  }

  /** Puts the refresh token (when there is one) into the cookie and answers the rest. */
  private signedIn(res: Response, tokens: Tokens): AccessToken {
    if (tokens.refreshToken)
      res.cookie(
        REFRESH_COOKIE,
        tokens.refreshToken,
        refreshCookieOptions(this.options.appUrl),
      );
    return { accessToken: tokens.accessToken };
  }
}
