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
  exports: [TransactionsService], // the AI chat module will use it for tool calling
})
export class TransactionsModule {}
