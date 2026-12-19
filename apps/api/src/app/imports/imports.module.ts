import { Module } from '@nestjs/common';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { ImportsController } from './imports.controller';
import { ImportsService } from './imports.service';

@Module({
  imports: [TransactionsModule, ExchangeRatesModule],
  controllers: [ImportsController],
  providers: [ImportsService],
})
export class ImportsModule {}
