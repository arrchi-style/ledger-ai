import { Module } from '@nestjs/common';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { P2pModule } from '../p2p/p2p.module';
import { RateLimitModule } from '../rate-limit/rate-limit.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { WalletsModule } from '../wallets/wallets.module';
import { ImportsController } from './imports.controller';
import { ImportsService } from './imports.service';

@Module({
  imports: [
    TransactionsModule,
    ExchangeRatesModule,
    P2pModule,
    RateLimitModule,
    WalletsModule,
  ],
  controllers: [ImportsController],
  providers: [ImportsService],
})
export class ImportsModule {}
