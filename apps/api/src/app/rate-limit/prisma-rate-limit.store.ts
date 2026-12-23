import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitHit, RateLimitStore, windowStart } from './rate-limit.store';

@Injectable()
export class PrismaRateLimitStore extends RateLimitStore {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async hit(
    key: string,
    windowMs: number,
    now = new Date(),
  ): Promise<RateLimitHit> {
    const start = windowStart(now, windowMs);
    // One statement: two instances counting the same key at once both see their own increment.
    const [{ count }] = await this.prisma.$queryRaw<{ count: number }[]>`
      INSERT INTO rate_limits (key, window_start, count)
      VALUES (${key}, ${start}, 1)
      ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limits.count + 1
      RETURNING count`;
    return { count, resetAt: new Date(start.getTime() + windowMs) };
  }

  async purge(before: Date): Promise<number> {
    const { count } = await this.prisma.rateLimit.deleteMany({
      where: { windowStart: { lt: before } },
    });
    return count;
  }
}
