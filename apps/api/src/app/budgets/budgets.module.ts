import { Module } from '@nestjs/common';
import { BudgetsController } from './budgets.controller';
import { BudgetsRepository } from './budgets.repository';
import { PrismaBudgetsRepository } from './prisma-budgets.repository';

@Module({
  controllers: [BudgetsController],
  providers: [
    { provide: BudgetsRepository, useClass: PrismaBudgetsRepository },
  ],
  // The spending summary reads budgets to show each month's budget next to its spending.
  exports: [BudgetsRepository],
})
export class BudgetsModule {}
