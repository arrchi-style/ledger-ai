import { Module } from '@nestjs/common';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { P2pModule } from '../p2p/p2p.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { ImportsController } from './imports.controller';
import { ImportsService } from './imports.service';

@Module({
  imports: [TransactionsModule, ExchangeRatesModule, P2pModule],
  controllers: [ImportsController],
  providers: [ImportsService],
})
export class ImportsModule {}
