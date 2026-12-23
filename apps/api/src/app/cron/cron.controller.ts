import {
  Controller,
  Get,
  Headers,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { createHash, timingSafeEqual } from 'node:crypto';
import { Public } from '../auth/public.decorator';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { bookingDay } from '../exchange-rates/uah';
import { RateLimitStore } from '../rate-limit/rate-limit.store';

/** The oldest day the rate cache is filled back to: older than any statement imported so far. */
export const BACKFILL_FROM = '2015-01-01';
/** Days fetched per run: two range requests (~3 s each), well inside the 60 s function limit. */
export const BACKFILL_DAYS_PER_RUN = 730;
const DAY_MS = 24 * 60 * 60 * 1000;

const sha256 = (value: string) => createHash('sha256').update(value).digest();

/**
 * Daily housekeeping, called by Vercel Cron (`vercel.json`) with `Authorization: Bearer
 * $CRON_SECRET`. Without CRON_SECRET the route does not exist (404).
 * - Fills the NBU rate cache ahead of time (today, and the history back to BACKFILL_FROM over the
 *   first runs), so an import or the $ feed seldom waits for NBU, or fails when NBU is down.
 * - Deletes rate-limit windows older than a day.
 */
@ApiExcludeController()
@Public()
@Controller('cron')
export class CronController {
  constructor(
    private readonly rates: ExchangeRatesService,
    private readonly limits: RateLimitStore,
  ) {}

  @Get('daily')
  async daily(@Headers('authorization') authorization: string | undefined) {
    const secret = process.env['CRON_SECRET'];
    if (!secret) throw new NotFoundException();
    // Hashes have equal length, so the comparison is constant-time whatever was sent.
    if (
      !timingSafeEqual(sha256(authorization ?? ''), sha256(`Bearer ${secret}`))
    )
      throw new UnauthorizedException();

    const now = new Date();
    const rates = await this.rates.backfill(
      BACKFILL_FROM,
      bookingDay(now.toISOString()),
      BACKFILL_DAYS_PER_RUN,
    );
    const purgedRateLimits = await this.limits.purge(
      new Date(now.getTime() - DAY_MS),
    );
    return { rates, purgedRateLimits };
  }
}
