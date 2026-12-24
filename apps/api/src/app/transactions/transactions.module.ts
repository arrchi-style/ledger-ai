import { Module } from '@nestjs/common';
import { BudgetsModule } from '../budgets/budgets.module';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { WalletsModule } from '../wallets/wallets.module';
import { RulesController } from './rules.controller';
import { PrismaTransactionsRepository } from './prisma-transactions.repository';
import { TransactionsController } from './transactions.controller';
import { TransactionsRepository } from './transactions.repository';
import { TransactionsService } from './transactions.service';

@Module({
  imports: [ExchangeRatesModule, BudgetsModule, WalletsModule],
  controllers: [TransactionsController, RulesController],
  providers: [
    TransactionsService,
    // Whoever asks for the abstract TransactionsRepository gets the Postgres implementation.
    { provide: TransactionsRepository, useClass: PrismaTransactionsRepository },
  ],
  // TransactionsService: the AI chat will use it for tool calling; the repository: imports.
  exports: [TransactionsService, TransactionsRepository],
})
export class TransactionsModule {}
