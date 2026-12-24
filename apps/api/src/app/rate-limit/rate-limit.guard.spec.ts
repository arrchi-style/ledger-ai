import { HttpException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  RateLimit,
  RateLimitGuard,
  type RateLimitRule,
} from './rate-limit.guard';
import { InMemoryRateLimitStore } from './rate-limit.store';

const day = 86_400_000;
const perUser: RateLimitRule = {
  name: 'ai',
  limit: 2,
  windowMs: day,
  by: 'user',
  message: 'Daily limit reached',
};
const shared: RateLimitRule = {
  name: 'ai-all',
  limit: 3,
  windowMs: day,
  by: 'global',
  message: 'The app is out of AI for today',
};

/** A route handler carrying the rules, and a request from the given user. */
function setup(...rules: RateLimitRule[]) {
  class Routes {
    @RateLimit(...rules)
    handler(): void {
      // only carries the metadata
    }
  }
  const guard = new RateLimitGuard(
    new Reflector(),
    new InMemoryRateLimitStore(),
  );
  const headers = new Map<string, string>();
  const call = (userId: string) =>
    guard.canActivate({
      getHandler: () => Routes.prototype.handler,
      getClass: () => Routes,
      switchToHttp: () => ({
        getRequest: () => ({ user: { sub: userId }, ip: '10.0.0.1' }),
        getResponse: () => ({
          setHeader: (k: string, v: string) => headers.set(k, v),
        }),
      }),
    } as unknown as ExecutionContext);
  return { call, headers };
}

async function refusal(promise: Promise<boolean>): Promise<HttpException> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof HttpException)) throw new Error('expected a refusal');
  return error;
}

describe('RateLimitGuard', () => {
  it('refuses a user past their own limit with the rule message and Retry-After', async () => {
    const { call, headers } = setup(perUser);
    await call('alice');
    await call('alice');

    const error = await refusal(call('alice'));
    expect(error.getStatus()).toBe(429);
    expect(error.message).toBe('Daily limit reached');
    expect(Number(headers.get('Retry-After'))).toBeGreaterThan(0);
    await expect(call('bob')).resolves.toBe(true);
  });

  it('shares a global budget between all users', async () => {
    const { call } = setup(shared);
    await call('alice');
    await call('bob');
    await call('carol');

    const error = await refusal(call('dave'));
    expect(error.message).toBe('The app is out of AI for today');
  });

  it('does not spend the shared budget on a request the per-user rule refused', async () => {
    const { call } = setup(perUser, shared);
    await call('alice');
    await call('alice');
    await refusal(call('alice')); // over her own limit: the shared counter stays at 2

    await expect(call('bob')).resolves.toBe(true); // shared 3 of 3
    expect((await refusal(call('bob'))).message).toBe(
      'The app is out of AI for today',
    );
  });
});
