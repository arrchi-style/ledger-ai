import { apiErrorBody, type Locale } from '@ledger-ai/shared/models';
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from './public.decorator';

export interface JwtPayload {
  sub: string; // user id
  email: string;
  /** The read-only showcase account. */
  demo: boolean;
  /** The language picked in the web app, when one is. */
  locale?: Locale;
  /** The IANA zone saved in the account, when one is: where the user's months begin. */
  tz?: string;
  /** The name to show, when a sign-in provider gave one. */
  name?: string;
}

/** Requests that only read. Everything else changes data or uploads a file. */
const READ_ONLY_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Registered GLOBALLY (APP_GUARD in AuthModule): every route is protected by default,
 * @Public() opts out. Safer than remembering to add @UseGuards to each controller.
 * Guards run after middleware and BEFORE interceptors and pipes.
 *
 * It also makes the demo read-only in one place: any non-GET request with a demo token is 403,
 * so a new endpoint is read-only for the demo by default, without anyone remembering to add it.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Check the handler first, then the class
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: JwtPayload }>();
    const [scheme, token] = request.headers.authorization?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException(); // 401

    try {
      // Checks the signature (secret) and expiration (exp)
      request.user = await this.jwt.verifyAsync<JwtPayload>(token);
    } catch {
      throw new UnauthorizedException();
    }

    if (request.user.demo && !READ_ONLY_METHODS.has(request.method)) {
      throw new ForbiddenException(
        apiErrorBody(
          403,
          'demo-read-only',
          'The demo is read-only. Sign up to import your own statements.',
        ),
      );
    }
    return true;
  }
}
