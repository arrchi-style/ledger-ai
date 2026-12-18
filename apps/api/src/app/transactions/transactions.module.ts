import { Module } from '@nestjs/common';
import { PrismaTransactionsRepository } from './prisma-transactions.repository';
import { TransactionsController } from './transactions.controller';
import { TransactionsRepository } from './transactions.repository';
import { TransactionsService } from './transactions.service';

@Module({
  controllers: [TransactionsController],
  providers: [
    TransactionsService,
    // Whoever asks for the abstract TransactionsRepository gets the Postgres implementation.
    { provide: TransactionsRepository, useClass: PrismaTransactionsRepository },
  ],
  // TransactionsService: the AI chat will use it for tool calling; the repository: imports.
  exports: [TransactionsService, TransactionsRepository],
})
export class TransactionsModule {}
