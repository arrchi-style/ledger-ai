import { apiErrorBody } from '@ledger-ai/shared/models';
import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { JwtPayload } from '../auth/jwt-auth.guard';
import { RateLimitStore } from './rate-limit.store';

export interface RateLimitRule {
  /** Part of the key: routes that share a name share the budget. */
  readonly name: string;
  readonly limit: number;
  readonly windowMs: number;
  /** Count per client IP (public routes) or per signed-in user. */
  readonly by: 'ip' | 'user';
}

const RATE_LIMIT = Symbol('rate-limit');

/**
 * A strict limit that holds across every function instance (counted in Postgres). Route guards
 * run after the global ones, so for `by: 'user'` JwtAuthGuard has already put the user on the
 * request. The generous global throttle stays in memory: it costs no database write.
 */
export function RateLimit(rule: RateLimitRule) {
  return applyDecorators(
    SetMetadata(RATE_LIMIT, rule),
    UseGuards(RateLimitGuard),
  );
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly store: RateLimitStore,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<RateLimitRule | undefined>(
      RATE_LIMIT,
      [context.getHandler(), context.getClass()],
    );
    if (!rule) return true;
    const http = context.switchToHttp();
    const req = http.getRequest<Request & { user?: JwtPayload }>();
    // `trust proxy` is set, so req.ip is the client's address, not the proxy's.
    const who = rule.by === 'user' ? req.user?.sub : req.ip;
    if (!who) return true; // no user on a public route: nothing to count by
    const { count, resetAt } = await this.store.hit(
      `${rule.name}:${who}`,
      rule.windowMs,
    );
    if (count <= rule.limit) return true;
    const retryAfter = Math.max(
      1,
      Math.ceil((resetAt.getTime() - Date.now()) / 1000),
    );
    http.getResponse<Response>().setHeader('Retry-After', String(retryAfter));
    throw new HttpException(
      apiErrorBody(
        HttpStatus.TOO_MANY_REQUESTS,
        'rate-limited',
        'Too many requests, try again in a minute',
      ),
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
