import { Module } from '@nestjs/common';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { RateLimitModule } from '../rate-limit/rate-limit.module';
import { CronController } from './cron.controller';

@Module({
  imports: [ExchangeRatesModule, RateLimitModule],
  controllers: [CronController],
})
export class CronModule {}
