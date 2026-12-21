import { Module } from '@nestjs/common';
import { ExchangeRatesRepository } from './exchange-rates.repository';
import { ExchangeRatesService } from './exchange-rates.service';
import { PrismaExchangeRatesRepository } from './prisma-exchange-rates.repository';
import { NbuRateSource, RateSource } from './rate-source';

@Module({
  providers: [
    ExchangeRatesService,
    {
      provide: ExchangeRatesRepository,
      useClass: PrismaExchangeRatesRepository,
    },
    { provide: RateSource, useClass: NbuRateSource },
  ],
  // Imports price Wise and Binance rows with it; the feed fetches rates for its ₴ / $ toggle.
  exports: [ExchangeRatesService],
})
export class ExchangeRatesModule {}
