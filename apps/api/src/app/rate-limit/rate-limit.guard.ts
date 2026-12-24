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
  /**
   * Count per client IP (public routes), per signed-in user, or once for everyone: a budget the
   * whole app shares, such as a provider's free daily quota.
   */
  readonly by: 'ip' | 'user' | 'global';
  /** What the client is told when the limit is reached. Default: try again in a minute. */
  readonly message?: string;
}

const RATE_LIMIT = Symbol('rate-limit');
const DEFAULT_MESSAGE = 'Too many requests, try again in a minute';

/**
 * A strict limit that holds across every function instance (counted in Postgres). Route guards
 * run after the global ones, so for `by: 'user'` JwtAuthGuard has already put the user on the
 * request. The generous global throttle stays in memory: it costs no database write.
 *
 * Several rules are checked in order, and a request refused by one is not counted by the later
 * ones: put the per-user rule before the shared one, so one user over their limit does not use
 * up everyone's budget.
 */
export function RateLimit(...rules: readonly RateLimitRule[]) {
  return applyDecorators(
    SetMetadata(RATE_LIMIT, rules),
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
    const rules = this.reflector.getAllAndOverride<
      readonly RateLimitRule[] | undefined
    >(RATE_LIMIT, [context.getHandler(), context.getClass()]);
    if (!rules) return true;
    const http = context.switchToHttp();
    const req = http.getRequest<Request & { user?: JwtPayload }>();
    for (const rule of rules) {
      // `trust proxy` is set, so req.ip is the client's address, not the proxy's.
      const who =
        rule.by === 'global'
          ? 'global'
          : rule.by === 'user'
            ? req.user?.sub
            : req.ip;
      if (!who) continue; // no user on a public route: nothing to count by
      const { count, resetAt } = await this.store.hit(
        `${rule.name}:${who}`,
        rule.windowMs,
      );
      if (count <= rule.limit) continue;
      const retryAfter = Math.max(
        1,
        Math.ceil((resetAt.getTime() - Date.now()) / 1000),
      );
      http.getResponse<Response>().setHeader('Retry-After', String(retryAfter));
      throw new HttpException(
        apiErrorBody(
          HttpStatus.TOO_MANY_REQUESTS,
          'rate-limited',
          rule.message ?? DEFAULT_MESSAGE,
        ),
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }
}
