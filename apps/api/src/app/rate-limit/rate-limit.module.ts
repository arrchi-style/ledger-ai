import { Module } from '@nestjs/common';
import { PrismaRateLimitStore } from './prisma-rate-limit.store';
import { RateLimitGuard } from './rate-limit.guard';
import { RateLimitStore } from './rate-limit.store';

/** Imported by each module whose routes use @RateLimit (a route guard resolves there). */
@Module({
  providers: [
    { provide: RateLimitStore, useClass: PrismaRateLimitStore },
    RateLimitGuard,
  ],
  exports: [RateLimitStore, RateLimitGuard],
})
export class RateLimitModule {}
